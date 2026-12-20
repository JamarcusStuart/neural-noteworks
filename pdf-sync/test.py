import hashlib,io,tempfile,uuid,contextlib
from pathlib import Path
from PIL import Image
from render import render
from sync import sync

def block(text):
    return dict(type='paragraph',content=[dict(type='text',text=text,marks=[dict(type='bold'),dict(type='textStyle',attrs={'fontSize':'16px','color':'#663399'}),dict(type='highlight',attrs={'color':'#ffddaa'})])])
class Test:
    def __init__(self): self.records={}; self.fail=False; self.stale=False
    def index(self): return {k:v['version'] for k,v in self.records.items()}
    def load(self,k): return self.records[k].copy()
    def version(self,k): return self.index().get(k)
    def render(self,j):
        if self.fail: raise RuntimeError()
        if self.stale: self.records[a]['version']='5'
        return render(j,root)

with tempfile.TemporaryDirectory() as d:
    root=Path(d); s=Test()
    a,b,mid=[str(uuid.uuid4()) for i in range(3)]
    img=root/('a'*64)
    Image.new('RGB',(250,100),'blue').save(img,'WEBP')
    media={mid:[img.name,hashlib.sha256(img.read_bytes()).hexdigest()]}
    body=[block('Hello <b> & naïve Ω'),dict(type='noteMedia',attrs=dict(kind='image',attachmentId=mid,width=50,x=20)),
          dict(type='printBreak'),dict(type='deskGrid',attrs=dict(mode='line',ink='#508080',title='Chart',rows=[['A','B'],['one','-1'],['two','3']]))]
    j=dict(title='Same',content=dict(type='doc',content=body),media=media,version='1')
    s.records={a:j,b:dict(title='Same',content={},media={},version='1')}
    assert sync(root,s)==0
    p=root/(a+'.pdf'); first=p.read_bytes(); t=p.stat().st_mtime_ns
    assert sync(root,s)==0 and p.stat().st_mtime_ns==t
    j.update(title='Changed',version='3')
    s.fail=True
    with contextlib.redirect_stderr(io.StringIO()): assert sync(root,s)==1
    assert p.read_bytes()==first
    s.fail=False;s.stale=True
    assert sync(root,s)==0 and p.read_bytes()==first
    s.stale=False
    assert sync(root,s)==0 and p.read_bytes()!=first and len(list(root.glob('*.pdf')))==2
    del s.records[a]
    assert sync(root,s)==0 and not p.exists() and (root/(b+'.pdf')).exists()
    try: render(dict(j,media={}),root)
    except KeyError: pass
    else: raise AssertionError('foreign image')
    print('PASS PDF backfill, images, chart, blank, rename, duplicate titles, stale render, retry, deletion, isolation')
