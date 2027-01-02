import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {makeNotePDF,readNotePDF} from './pdf.mjs'
import {availableName,safeNotePath,folderNames,cleanName} from './libraryPaths.mjs'
import {atomic,writeJSON,ensure,readJSON,isId,requireThat,ApiError,json,formats,sniff,mediaRefs,stamp,uuid} from './storage.mjs'

export function originOf(raw){
  let url
  try{url=new URL(raw.trim())}catch{throw new ApiError(400,'Enter a complete HTTPS server address.')}
  requireThat(url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash,'Use an HTTPS origin, including the port if needed.')
  return url.origin
}
const proxyHeaders=['content-type','range','x-photo-owner','if-match','if-none-match']
const responseHeaders=['content-type','content-length','accept-ranges','content-range','content-disposition','etag','retry-after','last-modified']
// Server session tokens never leave this process and never enter the backup.
export class RemoteClient{
  constructor(origin,fetchImpl=fetch,vault=null){
    this.origin=originOf(origin);this.fetchImpl=fetchImpl;this.vault=vault
    this.token=vault?.read(this.origin)||'';this.account=null;this.epoch=0;this.pending=0;this.signingIn=false
  }
  reset({forget=true}={}){if(forget)this.vault?.forget(this.origin);this.token='';this.account=null;this.epoch++}
  async signIn(credentials,remember,adopt){
    requireThat(!this.signingIn,'Sign-in is already running',409)
    this.signingIn=true
    // Never let a newly submitted password accidentally authenticate as the old session.
    this.reset()
    try{
      if(credentials?.method==='pair'){
        const code=String(credentials.code??'').trim()
        requireThat(/^[A-Za-z0-9_-]{43}$/.test(code),'Paste the complete desktop code.')
        const res=await this.request('/api/auth/desktop/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code})})
        if(!res.ok)throw new ApiError(res.status,res.status===404?'Install the desktop connection update on this server.':res.status===429?'Too many attempts. Wait before retrying.':'Code expired or invalid. Generate a new code in your browser.')
      }else if(adopt){
        const value=await adopt(this.origin)
        requireThat(/^[0-9a-f]{64}$/.test(value||''),'Server sign-in was cancelled',409)
        this.token=value
      }else{
        const email=typeof credentials?.email==='string'?credentials.email.trim():''
        const password=credentials?.password
        requireThat(email.length>0&&email.length<=254&&typeof password==='string'&&password.length>0&&password.length<=128,'Enter your email and password')
        const res=await this.request('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password})})
        if(!res.ok){
          const message=res.status===401?'The server rejected this email or password. Try signing in on the server instead.':res.status===429?'Too many sign-in attempts. Wait before retrying.':res.status===403?'Server rejected the request origin.':res.status===400?'Server rejected the login data.':'The server could not complete sign-in.'
          throw new ApiError(res.status,message+' (HTTP '+res.status+')')
        }
      }
      requireThat(this.token,'Server did not issue a session cookie',502)
      const me=await this.get('/api/auth/me')
      requireThat(me.authenticated===true&&isId(me.userId),'Server could not verify your session',401)
      this.account=me.userId
      const remembered=remember===true&&this.vault?.save(this.origin,this.token)===true
      return {authenticated:true,remembered}
    }catch(e){this.reset();throw e}
    finally{this.signingIn=false}
  }
  async request(route,{method='GET',headers={},body,signal}={}){
    const url=new URL(route,this.origin)
    requireThat(url.origin===this.origin&&url.pathname.startsWith('/api/'),'Invalid server API path')
    const h=new Headers(headers);h.set('origin',this.origin);if(this.token)h.set('cookie','neural_session='+this.token)
    const epoch=this.epoch;this.pending++
    try{
      const r=await this.fetchImpl(url,{method,headers:h,body,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000),redirect:'error'})
      if(epoch!==this.epoch)throw new ApiError(409,'Server session changed')
      // Only accept the application's precisely formatted session cookie.
      if(url.pathname==='/api/auth/desktop/exchange'||url.pathname==='/api/auth/login'||url.pathname==='/api/auth/logout'||url.pathname==='/api/auth/me'){
        for(const line of r.headers.getSetCookie()){
          const match=/^neural_session=([0-9a-f]{64})(?:;|$)/.exec(line)
          if(match)this.token=match[1]
          else if(/^neural_session=;/.test(line))this.reset()
        }
      }
      if(r.status===401&&url.pathname==='/api/auth/me')this.reset()
      if(url.pathname==='/api/auth/logout'&&r.ok)this.reset()
      return r
    }finally{this.pending--}
  }
  async get(route){
    const r=await this.request(route)
    if(!r.ok)throw new ApiError(r.status,'Server returned '+r.status+' while reading '+route)
    requireThat(r.headers.get('content-type')?.includes('application/json'),'Unexpected server response',502)
    return r.json()
  }
  async proxy(req){
    const u=new URL(req.url),headers={}
    for(const key of proxyHeaders){const value=req.headers.get(key);if(value)headers[key]=value}
    const body=['GET','HEAD'].includes(req.method)?undefined:Buffer.from(await req.arrayBuffer())
    requireThat(!body||body.length<=27*1024*1024,'Upload too large',413)
    const r=await this.request(u.pathname+u.search,{method:req.method,headers,body})
    if(r.ok&&(u.pathname==='/api/auth/me'||u.pathname==='/api/auth/login')){
      const v=await r.clone().json().catch(()=>null)
      if(isId(v?.userId))this.account=v.userId
    }
    const type=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()
    // Never render arbitrary HTML or SVG served by a remote API at our privileged origin.
    if(r.body&&!['application/json','application/octet-stream','application/pdf','image/webp','image/png','image/jpeg','video/mp4','video/webm','text/plain'].includes(type)){
      await r.body.cancel();throw new ApiError(502,'Unexpected server response. Check your server address and version.')
    }
    const outgoing=new Headers({'cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox"})
    for(const key of responseHeaders){
      const value=r.headers.get(key)
      // Node fetch automatically decompresses upstream responses.
      if(value&&!(key==='content-length'&&r.headers.has('content-encoding')))outgoing.set(key,value)
    }
    if(type==='application/octet-stream'||type==='application/pdf')outgoing.set('content-disposition','attachment')
    return new Response(r.body,{status:r.status,headers:outgoing})
  }
}
const hash=v=>createHash('sha256').update(v).digest('hex').slice(0,24)
function backupWorkspace(root,space){
 const name=space.directory??space.id
 requireThat(typeof name==='string'&&name===path.basename(name)&&name!=='.'&&name!=='..'&&!name.includes('\\'),'Invalid backup workspace directory',500)
 return path.join(root,'workspaces',name)
}
const backupMedia=(dir,id)=>fs.existsSync(path.join(dir,'.media',id))?path.join(dir,'.media',id):path.join(dir,'media',id)
async function readBackupNote(dir,w,id){
 const n=w.noteFiles?.[id]?await readNotePDF(safeNotePath(dir,w.noteFiles[id])):readJSON(path.join(dir,'notes',id+'.json'))
 requireThat(n.id===id&&n.workspaceId===w.id,'Invalid backup note',500);return n
}
function recentDir(root,wid,nid){return path.join(root,'recent-saves',wid,nid)}
function recentFile(dir){return fs.existsSync(dir)?fs.readdirSync(dir).filter(n=>n.endsWith('.pdf')).map(n=>path.join(dir,n))[0]:undefined}

export class Mirror {
  constructor(root,remote,{pause=1200,onStatus=()=>{},renderPDF}={}){
    this.root=root;this.remote=remote;this.renderPDF=renderPDF;this.captures=new Set();this.pause=pause;this.onStatus=onStatus;this.running=null;this.status={state:'idle',last:null,error:''}
  }
  report(state,fields={}){this.status={...this.status,...fields,state};this.onStatus(this.status)}
  accountRoot(account){requireThat(isId(account));return path.join(this.root,hash(this.remote.origin),account)}
  run(){
    if(this.running)return this.running
    this.running=this.copy().catch(e=>{this.report('failed',{error:e.message||'Backup failed'});throw e}).finally(()=>{this.running=null})
    return this.running
  }
  async copy(){
    const epoch=this.remote.epoch
    const check=()=>requireThat(this.remote.epoch===epoch&&this.remote.token,'Sign in again to back up your notes.',401)
    const delay=()=>new Promise(r=>setTimeout(r,this.pause))
    const get=async route=>{check();const data=await this.remote.get(route);check();await delay();return data}
    this.report('running',{error:''})
    const me=await get('/api/auth/me')
    requireThat(isId(me.userId),'Cannot identify your account',401)
    const accountRoot=this.accountRoot(me.userId);this.remote.account=me.userId
    ensure(accountRoot)
    const indexPath=path.join(accountRoot,'index.json')
    const previous=readJSON(indexPath,{completedAt:null,workspaces:[]})
    const previousDir=previous.snapshot&&/^snapshot-[0-9a-f-]+$/.test(previous.snapshot)?path.join(accountRoot,previous.snapshot):null
    const snapshot='snapshot-'+uuid(),root=path.join(accountRoot,snapshot)
    ensure(root)
    this.report('running',{last:previous.completedAt,notes:0})
    const result=await get('/api/workspaces')
    requireThat(Array.isArray(result.workspaces),'Invalid workspace list',502)
    const workspaces=[];let count=0
    // Record incompleteness explicitly. Partial copies preserve every previous note file.
    writeJSON(path.join(accountRoot,'status.json'),{state:'running',startedAt:stamp()})
    try{
    for(const workspace of result.workspaces){
      requireThat(isId(workspace.id),'Invalid server workspace ID',502)
      const base='/api/workspaces/'+workspace.id
      const directory=availableName(path.join(root,'workspaces'),workspace.name),wdir=path.join(root,'workspaces',directory)
      const prevSpace=previous.workspaces?.find(w=>w.id===workspace.id)
      const prevW=previousDir&&prevSpace?backupWorkspace(previousDir,prevSpace):null
      const prevMeta=prevW?readJSON(path.join(prevW,'workspace.json'),null):null
      const {folders}=await get(base+'/folders'),{links}=await get(base+'/links'),{notes}=await get(base+'/notes')
      const organizer=await get(base+'/organizer')
      requireThat(Array.isArray(folders)&&Array.isArray(links)&&Array.isArray(notes),'Invalid server workspace',502)
      const activeNotes=[],noteFiles={},folderPath=folderNames({...workspace,folders,organizer})
      for(const note of notes){
        check();requireThat(isId(note.id)&&note.workspaceId===workspace.id,'Invalid server note ID',502)
        for(const attachment of mediaRefs(note.content)){
          const target=path.join(wdir,'.media',note.id)
          const candidates=[prevW&&backupMedia(prevW,note.id),path.join(recentDir(accountRoot,workspace.id,note.id),'.media'),path.join(accountRoot,'recent-saves',workspace.id,note.id+'-media')].filter(Boolean)
          const previousMedia=candidates.find(base=>Object.values(formats).some(ext=>fs.existsSync(path.join(base,attachment+'.'+ext))))
          const oldExt=previousMedia&&Object.values(formats).find(ext=>fs.existsSync(path.join(previousMedia,attachment+'.'+ext)))
          if(oldExt){ensure(target);try{fs.linkSync(path.join(previousMedia,attachment+'.'+oldExt),path.join(target,attachment+'.'+oldExt));continue}catch(e){if(e.code==='EEXIST')continue}}
          const response=await this.remote.request(base+'/notes/'+note.id+'/attachments/'+attachment+'/media')
          check()
          if(!response.ok)throw new ApiError(response.status,'A note attachment could not be backed up. Retry after checking the server.')
          const contentLength=Number(response.headers.get('content-length'))
          requireThat(!contentLength||contentLength<=25*1024*1024,'Remote media exceeds backup limit',413)
          const bytes=Buffer.from(await response.arrayBuffer()),type=sniff(bytes)
          requireThat(type&&bytes.length<=25*1024*1024,'Invalid remote media',502)
          atomic(path.join(target,attachment+'.'+formats[type]),bytes)
          await delay()
        }
        const folder=folderPath(note.folderId),relative=folder+'/'+availableName(path.join(wdir,...folder.split('/')),note.title,'.pdf')
        const target=safeNotePath(wdir,relative)
        let reused=false
        if(prevW&&prevMeta?.noteFiles?.[note.id]){
          try{const source=safeNotePath(prevW,prevMeta.noteFiles[note.id]);if(JSON.stringify(await readNotePDF(source))===JSON.stringify(note)){fs.linkSync(source,target);reused=true}}catch{}
        }
        if(!reused)atomic(target,await makeNotePDF(note,path.join(wdir,'.media',note.id),this.renderPDF))
        check();noteFiles[note.id]=relative;activeNotes.push(note.id);count++
      }
      writeJSON(path.join(wdir,'workspace.json'),{...workspace,folders,links,organizer,activeNotes,noteFiles})
      workspaces.push({id:workspace.id,name:workspace.name,directory,notes:activeNotes.length})
      this.report('running',{notes:count})
    }
    const atlas=await get('/api/atlas')
    check()
    writeJSON(path.join(root,'atlas.json'),atlas)
    const completedAt=stamp()
    // Only mark a complete pass after all note bodies and attachments have been saved.
    writeJSON(indexPath,{server:this.remote.origin,account:me.userId,completedAt,workspaces,notes:count,snapshot})
    writeJSON(path.join(accountRoot,'status.json'),{state:'complete',completedAt})
    for(const space of workspaces){
      const wdir=backupWorkspace(root,space),ws=readJSON(path.join(wdir,'workspace.json'))
      for(const id of ws.activeNotes){
        // Never remove an in-progress write-through backup.
        if(this.captures.has(id))continue
        const dir=recentDir(accountRoot,space.id,id),legacy=path.join(accountRoot,'recent-saves',space.id,id+'.json')
        try{
          const latest=await readBackupNote(wdir,ws,id)
          const recent=recentFile(dir)
          if(recent&&JSON.stringify(await readNotePDF(recent))===JSON.stringify(latest)&&!this.captures.has(id))fs.rmSync(dir,{recursive:true,force:true})
          if(fs.existsSync(legacy)&&JSON.stringify(readJSON(legacy))===JSON.stringify(latest)&&!this.captures.has(id)){
            fs.rmSync(legacy);fs.rmSync(path.join(accountRoot,'recent-saves',space.id,id+'-media'),{recursive:true,force:true})
          }
        }catch{}
      }
    }
    if(previousDir&&previousDir!==root)try{fs.rmSync(previousDir,{recursive:true,force:true})}catch{}
    this.report('complete',{last:completedAt,notes:count,error:''})
    return this.status
    }catch(e){
      // The pointer remains on the previous verified backup when a scan fails.
      const current=readJSON(indexPath,null)
      if(current?.snapshot!==snapshot)try{fs.rmSync(root,{recursive:true,force:true})}catch{}
      throw e
    }
  }
  async capture(note){
    requireThat(isId(this.remote.account)&&isId(note.id)&&isId(note.workspaceId),'Could not identify saved note')
    const account=this.remote.account,epoch=this.remote.epoch,root=this.accountRoot(account)
    const recent=recentDir(root,note.workspaceId,note.id),target=path.join(recent,'.media')
    ensure(recent)
    this.captures.add(note.id)
    try{
      // First write a readable source PDF even if an image is temporarily unavailable.
      const old=recentFile(recent),name=cleanName(note.title)+'.pdf',dest=path.join(recent,name)
      atomic(dest,await makeNotePDF(note,target,this.renderPDF,{allowMissing:true}))
      if(old&&old!==dest&&fs.existsSync(old)&&fs.realpathSync(old)!==fs.realpathSync(dest))fs.rmSync(old,{force:true})
      const index=readJSON(path.join(root,'index.json'),null)
      const space=index?.workspaces?.find(w=>w.id===note.workspaceId)
      const last=index?.snapshot&&space&&/^snapshot-[0-9a-f-]+$/.test(index.snapshot)?backupMedia(backupWorkspace(path.join(root,index.snapshot),space),note.id):null
      let added=false
      for(const aid of mediaRefs(note.content)){
        if(Object.values(formats).some(ext=>fs.existsSync(path.join(target,aid+'.'+ext))))continue
        const ext=last&&Object.values(formats).find(ext=>fs.existsSync(path.join(last,aid+'.'+ext)))
        if(ext){ensure(target);try{fs.linkSync(path.join(last,aid+'.'+ext),path.join(target,aid+'.'+ext));added=true;continue}catch(e){if(e.code==='EEXIST')continue}}
        const r=await this.remote.request('/api/workspaces/'+note.workspaceId+'/notes/'+note.id+'/attachments/'+aid+'/media')
        requireThat(this.remote.epoch===epoch&&this.remote.account===account,'Account changed during backup',409)
        requireThat(r.ok,'One attachment could not be copied',502)
        const bytes=Buffer.from(await r.arrayBuffer()),type=sniff(bytes)
        requireThat(type&&bytes.length<=25*1024*1024,'Invalid backup attachment',502)
        atomic(path.join(target,aid+'.'+formats[type]),bytes);added=true
      }
      if(added)atomic(dest,await makeNotePDF(note,target,this.renderPDF))
    }finally{this.captures.delete(note.id)}
  }

}
export function listBackups(root){
  ensure(root)
  const all=[]
  for(const host of fs.readdirSync(root,{withFileTypes:true})){
    if(!host.isDirectory()||!/^[0-9a-f]{24}$/.test(host.name))continue
    const base=path.join(root,host.name)
    for(const user of fs.readdirSync(base,{withFileTypes:true})){
      if(!user.isDirectory()||!isId(user.name))continue
      const dir=path.join(base,user.name),index=readJSON(path.join(dir,'index.json'),null)
      if(index?.completedAt&&/^snapshot-[0-9a-f-]+$/.test(index.snapshot||'')&&fs.existsSync(path.join(dir,index.snapshot)))all.push({key:host.name+'/'+user.name,...index})
    }
  }
  return all
}
// Import an independent copy. Preserve the backup and assign all-new IDs.
export async function restoreBackup(local,root,key){
  const chosen=listBackups(root).find(b=>b.key===key)
  requireThat(chosen,'No complete backup is available',404)
  const source=path.join(root,chosen.key,chosen.snapshot)
  const workspaceMap=new Map(),noteMap=new Map()
  let notes=0
  for(const space of chosen.workspaces){
    requireThat(isId(space.id))
    const src=backupWorkspace(source,space),sw=readJSON(path.join(src,'workspace.json'))
    const w=local.createWorkspace(space.name.slice(0,99)+' (backup)')
    const o=await local.work(w.id),folders=new Map((sw.folders||[]).filter(f=>isId(f.id)).map(f=>[f.id,localId()]))
    workspaceMap.set(space.id,w.id)
    for(const id of sw.activeNotes){
      requireThat(isId(id));const n=await readBackupNote(src,sw,id),newId=localId()
      noteMap.set(id,newId)
      // Attachment IDs can remain unchanged since they are scoped to the new note.
      for(const aid of mediaRefs(n.content)){
        const from=backupMedia(src,id),dest=local.mediaDir(o,newId)
        for(const ext of Object.values(formats)){
          const p=path.join(from,aid+'.'+ext)
          if(fs.existsSync(p))atomic(path.join(dest,aid+'.'+ext),fs.readFileSync(p))
        }
      }
      await local.saveN(o,{...n,id:newId,workspaceId:w.id,folderId:folders.get(n.folderId)??null});notes++
    }
    const org=sw.organizer||{stars:[],parents:{},groups:[]}
    local.rehome(o,{...o.w,folders:(sw.folders||[]).filter(f=>folders.has(f.id)).map(f=>({...f,id:folders.get(f.id),workspaceId:w.id,parentId:folders.get(f.parentId)??null})),
      links:(sw.links||[]).filter(l=>noteMap.has(l.source)&&noteMap.has(l.target)).map(l=>({...l,id:localId(),workspaceId:w.id,source:noteMap.get(l.source),target:noteMap.get(l.target)})),
      organizer:{revision:0,stars:(org.stars||[]).map(id=>noteMap.get(id)).filter(Boolean),parents:Object.fromEntries(Object.entries(org.parents||{}).filter(([a,b])=>folders.has(a)&&folders.has(b)).map(([a,b])=>[folders.get(a),folders.get(b)])),groups:(org.groups||[]).map(g=>({...g,id:localId(),members:g.members.map(id=>noteMap.get(id)).filter(Boolean)}))}})
  }
  const atlas=readJSON(path.join(source,'atlas.json'),{})
  const bridges=(atlas.bridges||[]).filter(l=>noteMap.has(l.a)&&noteMap.has(l.b)).map(l=>({a:noteMap.get(l.a),b:noteMap.get(l.b)}))
  local.commit({...local.index,bridges:[...local.index.bridges,...bridges]})
  return {notes,workspaces:workspaceMap.size}
}
import {randomUUID as localId} from 'node:crypto'
