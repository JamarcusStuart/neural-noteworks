"""Operator-only read-only database export. No web routes or changes to notes."""
import fcntl, json, os, re, subprocess, sys, tempfile, uuid
from pathlib import Path

def execute(args, data=None, timeout=60):
    return subprocess.run(args,input=data,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                          check=True,timeout=timeout).stdout

def atomic(path,data):
    with tempfile.NamedTemporaryFile(dir=path.parent,prefix='.building-',delete=False) as f:
        tmp=Path(f.name)
        try:
            f.write(data); f.flush(); os.fsync(f.fileno()); f.close()
            os.replace(tmp,path)
            d=os.open(path.parent,os.O_DIRECTORY)
            try: os.fsync(d)
            finally: os.close(d)
        finally: tmp.unlink(missing_ok=True)

def safe_id(value):
    if str(uuid.UUID(value))!=value: raise ValueError('invalid id')
    return value

VERSION="n.xmin::text || ':' || n.updated_at::text"
class Source:
    def __init__(self,project):
        if not re.fullmatch('[a-z][a-z0-9-]{0,47}',project): raise ValueError('project')
        def container(svc):
            ids=execute(['docker','ps','-q','--filter','label=com.docker.compose.project='+project,
                         '--filter','label=com.docker.compose.service='+svc]).decode().split()
            if len(ids)!=1: raise RuntimeError('service unavailable')
            return ids[0]
        self.db=container('db')
        volume=execute(['docker','inspect','-f','{{range .Mounts}}{{if eq .Destination "/app/media"}}{{.Name}}{{end}}{{end}}',container('api')]).decode().strip()
        if volume!=project+'_media': raise RuntimeError('unexpected volume')
        self.volume=volume
        self.image=execute(['docker','image','inspect','-f','{{.Id}}',project+'-pdf:local']).decode().strip()
    def query(self,sql):
        raw=execute(['docker','exec','-i','-e','PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=20000',
            self.db,'psql','-XqAt','-U','postgres','-d','neural_notes','-v','ON_ERROR_STOP=1'],
            ("SET row_security=off; "+sql+";").encode(),30)
        return json.loads(raw)
    def index(self):
        return self.query(f"SELECT coalesce(json_object_agg(n.id,{VERSION}),'{{}}'::json) FROM public.notes n")
    def load(self,k):
        return self.query(self.job_sql(k))
    def job_sql(self,k):
        return f"""SELECT coalesce((SELECT json_build_object('title',n.title,'content',n.content,
        'version',{VERSION},'media',coalesce((SELECT json_object_agg(a.id,json_build_array(a.storage_key,a.sha256))
        FROM public.note_attachments na JOIN public.attachments a ON a.id=na.attachment_id AND a.workspace_id=na.workspace_id
        WHERE na.note_id=n.id AND na.workspace_id=n.workspace_id AND a.status='ready' AND a.kind='image'
        AND a.media_type='image/webp'),'{{}}'::json)) FROM public.notes n WHERE n.id='{safe_id(k)}'),'null'::json)"""
    def version(self,k):
        return self.query(f"SELECT coalesce((SELECT to_json({VERSION}) FROM public.notes n WHERE n.id='{safe_id(k)}'),'null'::json)")
    def render(self,job):
        return execute(['docker','run','--rm','-i','--pull=never','--network=none','--log-driver=none',
         '--user=1000:1000','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges:true',
         '--memory=768m','--cpus=1','--pids-limit=48','--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=64m',
         '--mount','type=volume,src='+self.volume+',dst=/media,readonly,volume-nocopy',
         self.image],json.dumps(job,ensure_ascii=False).encode(),100)

def sync(root,source):
    state=root/'.index.json'
    old=json.loads(state.read_bytes()) if state.exists() else {}
    live=source.index()
    for k in [*live,*old]: safe_id(k)
    for f in root.glob('.building-*'): f.unlink()
    def save(): atomic(state,json.dumps(old,sort_keys=True).encode())
    for k in set(old)-set(live):
        if source.version(k) is None:
            (root/(k+'.pdf')).unlink(missing_ok=True)
            del old[k]
    if set(live)-set(old):
        old.update({k:None for k in set(live)-set(old)})
        save()
    errors=changes=0
    for k,v in live.items():
        target=root/(k+'.pdf')
        if old.get(k)==v and target.is_file() and target.stat().st_size>0: continue
        try:
            job=source.load(k)
            if not job: continue
            pdf=source.render(job)
            if not pdf.startswith(b'%PDF-') or not pdf.rstrip().endswith(b'%%EOF'): raise ValueError('invalid PDF')
            if source.version(k)!=job['version']: continue
            atomic(target,pdf)
            old[k]=job['version']
            changes+=1
        except Exception as e:
            errors+=1
            print('Retry pending:',k,type(e).__name__,file=sys.stderr)
    if not state.exists() or json.loads(state.read_bytes())!=old: save()
    pending=sum(old.get(k)!=v for k,v in live.items())
    print('Notes:',len(live),'updated:',changes,'pending at snapshot:',pending,'errors:',errors)
    return errors

if __name__=='__main__':
    os.umask(0o077)
    root=Path(sys.argv[2])
    if not root.is_absolute() or root.is_symlink() or not root.is_dir() or root.stat().st_uid!=os.getuid() or root.stat().st_mode&0o077:
        raise SystemExit('Expected a private operator-owned PDF directory')
    with (root/'.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if sync(root,Source(sys.argv[1])): sys.exit(1)
