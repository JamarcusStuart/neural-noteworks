import fs from 'node:fs'
import path from 'node:path'
import {uuid,stamp,isId,ensure,atomic,writeJSON,readJSON,directories,emptyDoc,emptyOrg,color,json,ApiError,requireThat,notFound,text,assertDoc,formats,sniff,mediaFile,bytesResponse} from './storage.mjs'
import {measure,settle} from './sparks.mjs'
import {makeNotePDF,readNotePDF} from './pdf.mjs'
import {availableName,namedDirs,safeNotePath,folderNames,cleanupEmpty,cleanName} from './libraryPaths.mjs'
const identityDefaults=()=>({id:uuid(),name:'Local account',photo:null,preferences:{},calendar:[],layouts:{},bridges:[],sparks:{era:1}})
const samePair=(a,b,x,y)=>a===x&&b===y||a===y&&b===x
const bodyJSON=async req=>{try{return await req.json()}catch{throw new ApiError(400,'Invalid JSON')}}
export class LocalLibrary {
  constructor(root,{normalizePhoto,renderPDF}={}){
    this.root=root;this.normalizePhoto=normalizePhoto;this.renderPDF=renderPDF
    ensure(root);ensure(path.join(root,'workspaces'));ensure(path.join(root,'trash'))
    this.indexFile=path.join(root,'library.json')
    this.index=readJSON(this.indexFile,identityDefaults())
    if(!fs.existsSync(this.indexFile))writeJSON(this.indexFile,this.index)
    this.queue=Promise.resolve()
    this.cache=new Map()
  }
  commit(data){writeJSON(this.indexFile,data);this.index=data}
  workspaceDirs(){return namedDirs(path.join(this.root,'workspaces')).filter(p=>fs.existsSync(path.join(p,'workspace.json')))}
  dir(id){
    requireThat(isId(id))
    const matching=this.workspaceDirs().filter(p=>readJSON(path.join(p,'workspace.json')).id===id)
    requireThat(matching.length<=1,'Duplicate workspace ID',500)
    return matching[0]
  }
  async work(id){
    if(this.cache.has(id))return this.cache.get(id)
    const p=this.dir(id);if(!p)notFound()
    const w=readJSON(path.join(p,'workspace.json'));requireThat(w.id===id,'Damaged workspace file',500)
    const o={p,w:{...w,noteFiles:w.noteFiles||{}},notes:new Map()}
    ensure(path.join(p,'notes'))
    for(const [noteId,relative] of Object.entries(o.w.noteFiles)){
      requireThat(isId(noteId),'Invalid note ID',500)
      const note=await readNotePDF(safeNotePath(p,relative))
      requireThat(note.id===noteId&&note.workspaceId===id,'Damaged note file',500)
      o.notes.set(note.id,note)
    }
    // Upgrade an old library in place. Each source remains intact until its PDF
    // and the workspace's atomic filename index have been committed.
    const legacy=fs.readdirSync(path.join(p,'notes')).filter(f=>f.endsWith('.json')&&isId(f.slice(0,-5)))
    for(const file of legacy){
      const source=path.join(p,'notes',file),note=readJSON(source)
      requireThat(note.id===file.slice(0,-5)&&note.workspaceId===id,'Damaged note file',500)
      if(!o.notes.has(note.id)){
        // Reuse a fully written PDF left by an interrupted conversion.
        const preferred=folderNames(o.w)(note.folderId)+'/'+cleanName(note.title)+'.pdf'
        const candidate=safeNotePath(p,preferred)
        let recovered=false
        if(fs.existsSync(candidate)){
          try{
            const existing=await readNotePDF(candidate)
            if(JSON.stringify(existing)===JSON.stringify(note)){
              this.saveW(o,{...o.w,noteFiles:{...o.w.noteFiles,[note.id]:preferred}});o.notes.set(note.id,note);recovered=true
            }
          }catch{}
        }
        if(!recovered)await this.saveN(o,note)
      }
      const recovery=path.join(this.root,'.migration-backups',id)
      ensure(recovery)
      // Never overwrite an earlier recovery copy.
      fs.renameSync(source,path.join(recovery,availableName(recovery,note.title,'.json')))
    }
    // Rename old UUID workspace directories to human-readable names only after
    // their data has been converted. Existing media and workspace metadata move together.
    const oldMedia=path.join(o.p,'media'),newMedia=path.join(o.p,'.media')
    if(fs.existsSync(oldMedia)&&!fs.existsSync(newMedia))fs.renameSync(oldMedia,newMedia)
    else if(fs.existsSync(oldMedia)){
      for(const id of directories(oldMedia)){
        const from=path.join(oldMedia,id),to=path.join(newMedia,id)
        if(!fs.existsSync(to))fs.renameSync(from,to)
      }
      try{fs.rmdirSync(oldMedia)}catch{}
    }
    if(path.basename(o.p)===id)this.renameWorkspaceDirectory(o,o.w.name)
    this.cache.set(id,o);return o
  }
  async all(){const out=[];for(const p of this.workspaceDirs()){const id=readJSON(path.join(p,'workspace.json')).id;out.push(await this.work(id))}return out}
  saveW(o,w){const next={...w,noteFiles:w.noteFiles??o.w.noteFiles??{}};writeJSON(path.join(o.p,'workspace.json'),next);o.w=next}
  fileFor(o,n){const r=o.w.noteFiles?.[n.id];return r?safeNotePath(o.p,r):null}
  filename(o,n,w=o.w,old=o.w.noteFiles?.[n.id]){
    const folder=folderNames(w)(n.folderId),dir=path.join(o.p,...folder.split('/'))
    const base=cleanName(n.title)
    if(old&&path.posix.dirname(old)===folder){
      const previous=o.notes.get(n.id)
      if(previous?.title===n.title||path.posix.basename(old)===base+'.pdf')return old
    }
    // Check the real directory so an unrelated user PDF is never overwritten.
    const keep=old&&path.posix.dirname(old)===folder?path.posix.basename(old):''
    safeNotePath(o.p,folder+'/.check.pdf')
    return folder+'/'+availableName(dir,base,'.pdf',keep)
  }
  async saveN(o,n){
    const old=o.w.noteFiles?.[n.id];let relative=this.filename(o,n),target=safeNotePath(o.p,relative)
    if(old&&old!==relative&&fs.existsSync(target)){const prior=safeNotePath(o.p,old);if(fs.realpathSync(target)===fs.realpathSync(prior)){relative=old;target=prior}}
    const pdf=await makeNotePDF(n,this.mediaDir(o,n.id),this.renderPDF)
    atomic(target,pdf)
    // For a rename, commit the new path before removing the previous PDF.
    if(old!==relative){
      try{this.saveW(o,{...o.w,noteFiles:{...o.w.noteFiles,[n.id]:relative}})}
      catch(e){if(!old||old!==relative)fs.rmSync(target,{force:true});throw e}
      o.notes.set(n.id,n)
      if(old){const prior=safeNotePath(o.p,old);fs.rmSync(prior,{force:true});cleanupEmpty(path.dirname(prior),path.join(o.p,'notes'))}
    }
    o.notes.set(n.id,n)
  }
  renameWorkspaceDirectory(o,name){
    const parent=path.dirname(o.p),old=path.basename(o.p),next=availableName(parent,name,'',old)
    if(next===old)return
    const target=path.join(parent,next)
    if(target!==o.p){fs.renameSync(o.p,target);o.p=target}
  }
  // Re-home existing PDFs when folder names or parent relationships change.
  // All destination files are copied first, followed by one metadata commit.
  rehome(o,w){
    const files={...o.w.noteFiles},moves=[]
    try{
      for(const n of o.notes.values()){
        const old=files[n.id],relative=this.filename(o,n,w,old)
        if(old===relative)continue
        const from=safeNotePath(o.p,old),to=safeNotePath(o.p,relative)
        atomic(to,fs.readFileSync(from));moves.push({from,to});files[n.id]=relative
      }
      this.saveW(o,{...w,noteFiles:files})
    }catch(e){for(const {to} of moves)fs.rmSync(to,{force:true});throw e}
    for(const {from} of moves){fs.rmSync(from,{force:true});cleanupEmpty(path.dirname(from),path.join(o.p,'notes'))}
  }
  createWorkspace(name){
    const id=uuid(),parent=path.join(this.root,'workspaces'),p=path.join(parent,availableName(parent,name)),w={id,name,createdAt:stamp(),updatedAt:stamp(),folders:[],links:[],organizer:emptyOrg(),noteFiles:{}}
    ensure(path.join(p,'notes'));writeJSON(path.join(p,'workspace.json'),w)
    this.cache.set(id,{p,w,notes:new Map()});return w
  }
  summary(w){const {id,name,createdAt,updatedAt}=w;return {id,name,createdAt,updatedAt}}
  mediaDir(o,id){
    const legacy=path.join(o.p,'media',id)
    return fs.existsSync(legacy)?legacy:path.join(o.p,'.media',id)
  }
  profile(){return {name:this.index.name,email:'',sessions:1}}
  async topology(){
    const all=await this.all(),spaces=all.map(o=>this.summary(o.w)),notes=all.flatMap(o=>[...o.notes.values()].map(n=>({...n,hub:o.w.id}))),known=new Set(notes.map(n=>n.id))
    const links=all.flatMap(o=>o.w.links).filter(l=>known.has(l.source)&&known.has(l.target))
    const bridges=this.index.bridges.filter(l=>known.has(l.a)&&known.has(l.b))
    return {spaces,notes,links,bridges}
  }
  async handle(req){
    // Serialize mutations and reads around async multipart parsing.
    const run=this.queue.then(()=>this.route(req)).catch(e=>json({error:e instanceof ApiError?e.message:'Local storage operation failed. Check disk space and permissions.'},e.status||500))
    this.queue=run.then(()=>{})
    return run
  }
  async route(req){
    const u=new URL(req.url),p=u.pathname,m=req.method,read=m==='GET',s=this.index
    const b=()=>bodyJSON(req)
    if(p==='/api/health')return json({status:'ok',database:'connected',local:true})
    if(p==='/api/auth/me')return json({authenticated:true,userId:s.id})
    if(p==='/api/auth/logout')return json({authenticated:false})
    if(p==='/api/legal'){
      if(read)return json({account:s.id,version:'v1',acceptedAt:s.acceptedAt??null})
      const v=await b();requireThat(v.account===s.id&&v.version==='v1'&&v.age===true&&v.agree===true)
      const acceptedAt=stamp();this.commit({...s,acceptedAt});return json({account:s.id,version:'v1',acceptedAt})
    }
    if(p==='/api/admin/access')return json({allowed:false})
    if(p==='/api/personal'){
      if(read)return json(this.profile())
      const v=await b();requireThat(v.op==='name','Server account settings require a connected server',409)
      this.commit({...s,name:text(v.value,80,true)||'Local account'});return json(this.profile())
    }
    if(p==='/api/preferences'){
      if(read)return json({preferences:s.preferences,hasPreferences:true})
      const v=await b();requireThat(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length<=50&&Object.values(v).every(x=>typeof x==='string'&&x.length<100))
      this.commit({...s,preferences:v});return json({preferences:v})
    }
    if(p==='/api/account/photo'){
      if(read)return json({id:s.id,photo:s.photo})
      requireThat(req.headers.get('x-photo-owner')===s.id,'Account changed',409)
      if(m==='DELETE'){this.commit({...s,photo:null});return new Response(null,{status:204})}
      const f=(await req.formData()).get('file');requireThat(f&&typeof f.arrayBuffer==='function'&&f.size<=786432&&f.size>0)
      const bytes=Buffer.from(await f.arrayBuffer());requireThat(sniff(bytes)?.startsWith('image/'))
      const photo=this.normalizePhoto?this.normalizePhoto(bytes):bytes
      this.commit({...s,photo:photo.toString('base64')});return new Response(null,{status:204})
    }
    if(p==='/api/calendar'){
      if(read){
        const from=u.searchParams.get('from');requireThat(/^\d{4}-\d{2}-\d{2}$/.test(from||''))
        const end=new Date(Date.parse(from+'T00:00:00Z')+42*86400000).toISOString().slice(0,10)
        return json({events:s.calendar.filter(e=>e.date>=from&&e.date<end)})
      }
      const v=await b(),events=structuredClone(s.calendar)
      function event(e){requireThat(e&&color(e.color)&&/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(e.startTime)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(e.endTime)&&e.startTime<e.endTime,'Invalid event');return {title:text(e.title,300),description:text(e.description||'',10000,true),date:e.date,startTime:e.startTime,endTime:e.endTime,color:e.color}}
      let count=0
      if(v.action==='edit'||v.action==='delete'){
        const i=events.findIndex(e=>e.id===v.id&&e.version===v.version);requireThat(i>=0,'Event changed',409)
        if(v.action==='delete')events.splice(i,1);else events[i]={...events[i],...event(v.event),version:uuid()};count=1
      }else{
        const list=v.action==='import'?v.events:[v];requireThat(['import','add'].includes(v.action)&&Array.isArray(list)&&list.length<=250)
        for(const item of list){const key=v.action+':'+text(item.key,150);if(events.some(e=>e.key===key))continue;events.push({...event(item.event),key,id:uuid(),version:uuid()});count++}
      }
      this.commit({...s,calendar:events});return json({count})
    }
    if(p==='/api/layout'){
      const v=read?null:await b(),scope=read?u.searchParams.get('scope'):v.scope
      requireThat(scope==='atlas'||isId(scope));if(scope!=='atlas')await this.work(scope)
      const prev=s.layouts[scope]??{revision:null,points:[]}
      if(read)return json(prev)
      requireThat(prev.revision===v.revision,'Layout changed',409)
      requireThat(Array.isArray(v.points)&&v.points.length<=5000&&v.points.every(q=>typeof q.id==='string'&&q.id.length<=80&&Number.isFinite(q.x)&&Number.isFinite(q.y)))
      const revision=uuid();this.commit({...s,layouts:{...s.layouts,[scope]:{revision,points:v.points}}});return json({revision})
    }
    if(p==='/api/atlas'&&read){
      const {spaces,notes,links,bridges}=await this.topology()
      return json({spaces,notes:notes.map(n=>({id:n.id,title:n.title,color:n.color,hub:n.hub})),links:links.map(l=>({a:l.source,b:l.target})),bridges})
    }
    if(p==='/api/atlas/note-links'&&m==='PUT'){
      const v=await b(),{notes}=await this.topology(),a=notes.find(n=>n.id===v.a),bNote=notes.find(n=>n.id===v.b)
      requireThat(a&&bNote&&a.hub!==bNote.hub&&typeof v.connected==='boolean','Choose notes in different workspaces')
      const bridges=s.bridges.filter(l=>!samePair(l.a,l.b,v.a,v.b));if(v.connected)bridges.push({a:v.a,b:v.b})
      this.commit({...s,bridges});return json({ok:true})
    }
    if(p==='/api/sparks'&&m==='POST'){
      const v=await b();requireThat(['open','sync','buy'].includes(v.kind))
      const {spaces,notes,links,bridges}=await this.topology()
      const result=settle(s.sparks,notes.map(n=>({id:n.id,hub:n.hub,born:Math.floor(Date.parse(n.createdAt)/1000),edited:Math.floor(Date.parse(n.updatedAt)/1000),stats:measure(n.content)})),Math.floor(Date.now()/1000),v)
      this.commit({...s,sparks:result.state})
      if(v.kind==='open')return json({awarded:result.view.awarded})
      return json({...result.view,spaces,notes:notes.map(n=>({id:n.id,name:n.title,color:n.color,hub:n.hub})),links:[...links.map(l=>({source:l.source,target:l.target})),...bridges.map(l=>({source:l.a,target:l.b}))]})
    }
    if(p.startsWith('/api/friends'))return json({error:'Friends and sharing are available when connected to a server.'},409)
    if(p==='/api/workspaces'){
      if(read)return json({workspaces:(await this.all()).map(o=>this.summary(o.w))})
      if(m==='POST'){const v=await b();return json({workspace:this.summary(this.createWorkspace(text(v.name,120)))},201)}
    }
    const parts=p.split('/').filter(Boolean)
    if(parts[0]!=='api'||parts[1]!=='workspaces'||!isId(parts[2]))notFound()
    const o=await this.work(parts[2]),w=o.w,kind=parts[3],item=parts[4]
    if(!kind){
      if(m==='PATCH'){const v=await b(),next={...w,name:text(v.name,120),updatedAt:stamp()};this.saveW(o,next);this.renameWorkspaceDirectory(o,next.name);return json({workspace:this.summary(next)})}
      if(m==='DELETE'){fs.renameSync(o.p,path.join(this.root,'trash',w.id+'-'+Date.now()));this.cache.delete(w.id);return json({deleted:true})}
    }
    if(kind==='organizer'){
      const times=Object.fromEntries([...o.notes.values()].map(n=>[n.id,n.updatedAt]))
      const prev={...w.organizer,stars:w.organizer.stars.filter(id=>o.notes.has(id)),groups:w.organizer.groups.map(g=>({...g,members:g.members.filter(id=>o.notes.has(id))}))}
      if(read)return json({...prev,times})
      const v=await b();requireThat(v.revision===prev.revision,'Collections changed',409)
      requireThat(Array.isArray(v.stars)&&Array.isArray(v.groups)&&v.parents&&typeof v.parents==='object'&&v.groups.length<=500)
      const folderIds=new Set(w.folders.map(f=>f.id))
      for(const [child,parent] of Object.entries(v.parents)){
        requireThat(folderIds.has(child)&&folderIds.has(parent),'Folder unavailable')
        const seen=new Set([child]);let cursor=parent
        while(cursor){requireThat(!seen.has(cursor),'Folder nesting cycle');seen.add(cursor);cursor=v.parents[cursor]}
      }
      const next={revision:prev.revision+1,stars:[...new Set(v.stars.filter(id=>o.notes.has(id)))],parents:v.parents,groups:v.groups.map(g=>{requireThat(isId(g.id)&&Array.isArray(g.members)&&Number.isInteger(g.days)&&g.days>=0);return {id:g.id,name:text(g.name,100),members:[...new Set(g.members.filter(id=>o.notes.has(id)))],query:text(g.query||'',120,true),days:g.days}})}
      this.rehome(o,{...w,organizer:next});return json({revision:next.revision})
    }
    if(kind==='folders'){
      if(read)return json({folders:w.folders})
      const v=await b();requireThat(color(v.color),'Invalid folder color')
      const name=text(v.name,120);requireThat(!w.folders.some(f=>f.id!==item&&f.name.toLowerCase()===name.toLowerCase()),'Folder name already exists',409)
      let folder
      if(m==='POST'&&!item)folder={id:uuid(),workspaceId:w.id,parentId:null,name,color:v.color,createdAt:stamp(),updatedAt:stamp()}
      else {const old=w.folders.find(f=>f.id===item);if(!old)notFound();folder={...old,name,color:v.color,updatedAt:stamp()}}
      this.rehome(o,{...w,folders:[...w.folders.filter(f=>f.id!==item),folder]});return json({folder},m==='POST'?201:200)
    }
    if(kind==='links'){
      const links=w.links.filter(l=>o.notes.has(l.source)&&o.notes.has(l.target))
      if(read)return json({links})
      if(m==='POST'){
        const v=await b(),{sourceId:a,targetId:bId}=v;requireThat(a!==bId&&o.notes.has(a)&&o.notes.has(bId),'Choose two notes')
        const old=links.find(l=>samePair(l.source,l.target,a,bId));if(old)return json({link:old,created:false})
        const link={id:uuid(),workspaceId:w.id,source:a,target:bId,createdAt:stamp()};this.saveW(o,{...w,links:[...links,link]});return json({link,created:true},201)
      }
      if(m==='DELETE'){this.saveW(o,{...w,links:links.filter(l=>!samePair(l.source,l.target,item,parts[5]))});return json({deleted:true})}
    }
    if(kind==='notes'){
      if(!item&&read)return json({notes:[...o.notes.values()]})
      if(!item&&m==='POST'){
        const v=await b(),id=uuid(),folderId=v.folderId??null
        requireThat(!folderId||w.folders.some(f=>f.id===folderId),'Folder unavailable')
        requireThat(color(v.color??'#83def4'),'Invalid note color')
        const note={id,workspaceId:w.id,folderId,title:text(v.title,500),color:v.color??'#83def4',content:assertDoc(v.content??emptyDoc()),createdAt:stamp(),updatedAt:stamp()};await this.saveN(o,note);return json({note},201)
      }
      const note=o.notes.get(item);if(!note)notFound()
      if(parts[5]==='attachments'){
        if(m==='POST'){
          const file=(await req.formData()).get('file');requireThat(file&&typeof file.arrayBuffer==='function'&&file.size>0&&file.size<=25*1024*1024,'Choose a file up to 25 MiB',413)
          const bytes=Buffer.from(await file.arrayBuffer()),type=sniff(bytes),video=u.searchParams.get('kind')==='video'
          requireThat(type&&(video?type.startsWith('video/'):type.startsWith('image/')),'Unsupported media. Use JPEG, PNG, WebP, MP4 or WebM.',422)
          const id=uuid();atomic(path.join(this.mediaDir(o,note.id),id+'.'+formats[type]),bytes)
          return json({attachment:{id,kind:video?'video':'image',mediaType:type,sizeBytes:bytes.length}},201)
        }
        if(read&&parts[7]==='media')return bytesResponse(mediaFile(this.mediaDir(o,note.id),parts[6]),req.headers.get('range'))
      }
      if(parts.length===5){
        if(read)return json({note})
        if(m==='PATCH'){
          const v=await b(),next={...note,updatedAt:stamp()}
          if(Object.hasOwn(v,'title'))next.title=text(v.title,500)
          if(Object.hasOwn(v,'content'))next.content=assertDoc(v.content)
          if(Object.hasOwn(v,'color')){requireThat(color(v.color));next.color=v.color}
          if(Object.hasOwn(v,'folderId')){requireThat(v.folderId===null||w.folders.some(f=>f.id===v.folderId),'Folder unavailable');next.folderId=v.folderId}
          await this.saveN(o,next);return json({note:next})
        }
        if(m==='DELETE'){
          const trash=path.join(this.root,'trash',note.id+'-'+Date.now());ensure(trash)
          const old=this.fileFor(o,note),files={...o.w.noteFiles};delete files[note.id]
          const dest=path.join(trash,cleanName(note.title)+'.pdf');atomic(dest,fs.readFileSync(old))
          this.saveW(o,{...o.w,noteFiles:files});fs.rmSync(old);cleanupEmpty(path.dirname(old),path.join(o.p,'notes'));o.notes.delete(note.id)
          const media=this.mediaDir(o,note.id);if(fs.existsSync(media))fs.renameSync(media,path.join(trash,'media'))
          return json({deleted:true})
        }
      }
    }
    notFound()
  }
}
