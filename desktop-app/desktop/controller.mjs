import path from 'node:path'
import {NoteImporter,listLocalNotes} from './importNotes.mjs'
import {LocalLibrary} from './local.mjs'
import {RemoteClient,Mirror,originOf,listBackups,restoreBackup} from './server.mjs'
import {ApiError,requireThat,json,readJSON,writeJSON,ensure,isId} from './storage.mjs'

export class DesktopController {
  constructor({root,configFile,fetchImpl=fetch,reveal=()=>{},normalizePhoto,savePDF,renderPDF,mirrorPause=1200,vault=null,browserSignIn,importPause=750}){
    this.root=root;ensure(root);this.vault=vault;this.browserSignIn=browserSignIn;this.importPause=importPause;this.importing=false;this.importStatus=null
    this.configFile=configFile;this.fetchImpl=fetchImpl;this.reveal=reveal;this.savePDF=savePDF;this.renderPDF=renderPDF;this.mirrorPause=mirrorPause
    this.config=readJSON(configFile,{mode:'local',server:'',redundant:false})
    this.local=new LocalLibrary(path.join(root,'local'),{normalizePhoto,renderPDF})
    this.backupRoot=path.join(root,'server-backups');ensure(this.backupRoot)
    this.remote=null;this.mirror=null;this.timer=null;this.writes=0;this.switching=false
    if(this.config.server)this.setRemote(this.config.server)
  }
  setRemote(origin){
    this.remote?.reset({forget:false})
    this.remote=origin?new RemoteClient(origin,this.fetchImpl,this.vault):null
    this.mirror=this.remote?new Mirror(this.backupRoot,this.remote,{pause:this.mirrorPause,renderPDF:this.renderPDF}):null
  }
  schedule(delay=15000){
    if(this.importing||this.config.mode!=='server'||!this.config.redundant||!this.remote?.token)return
    if(this.timer)clearTimeout(this.timer)
    this.timer=setTimeout(()=>{this.timer=null;void this.backup().catch(()=>{})},delay)
    this.timer.unref?.()
  }
  async backup(){
    if(this.importing||this.config.mode!=='server'||!this.config.redundant||!this.remote?.token)throw new ApiError(409,'Sign in to the server and enable redundant notes first.')
    const mirror=this.mirror
    try{return await mirror.run()}finally{if(mirror===this.mirror)this.schedule(300000)}
  }
  status(){
    const backups=listBackups(this.backupRoot).map(({key,server,completedAt,notes,workspaces})=>({key,server,completedAt,notes,workspaces:workspaces.length}))
    return {...this.config,root:this.root,canRemember:this.vault?.available()===true,browserSignIn:!!this.browserSignIn,importing:this.importing,importStatus:this.importStatus,signedIn:!!this.remote?.token,backup:this.mirror?.status??{state:'idle',last:null,error:''},backups}
  }
  async dispatch(req){
    try{
      const u=new URL(req.url)
      if(u.pathname.startsWith('/desktop/'))return await this.desktop(req,u.pathname)
      if(!u.pathname.startsWith('/api/'))return json({error:'Not found'},404)
      if(this.switching||this.importing)return json({error:'A storage operation is running. Please wait.'},409)
      if(this.config.mode==='local')return await this.local.handle(req)
      requireThat(this.remote,'No server configured',409)
      const remote=this.remote,mirror=this.mirror,mutating=!['GET','HEAD'].includes(req.method)
      if(mutating)this.writes++
      try{
        const r=await remote.proxy(req)
        if(remote===this.remote&&r.ok&&this.config.redundant){
          // Store a write-through PDF copy of each server-acknowledged note immediately.
          if(mutating&&/^\/api\/workspaces\/[^/]+\/notes(?:\/[^/]+)?$/.test(u.pathname)&&['POST','PATCH'].includes(req.method)){
            try{
              if(!remote.account){const me=await remote.get('/api/auth/me');remote.account=me.userId}
              const v=await r.clone().json();if(v.note)await mirror.capture(v.note)
            }catch(e){mirror.report('failed',{error:'Server saved the note, but the local redundant copy failed. '+e.message})}
          }
          if(u.pathname==='/api/auth/me'||u.pathname==='/api/auth/login')this.schedule(1000)
          else if(mutating&&!['/api/sparks','/api/layout','/api/auth/logout'].includes(u.pathname))this.schedule()
        }
        return r
      }finally{if(mutating)this.writes--}
    }catch(e){return json({error:e instanceof ApiError?e.message:'Could not complete the request. Check your connection or local storage.'},e.status||503)}
  }
  async desktop(req,p){
    if(p==='/desktop/status'&&req.method==='GET')return json(this.status())
    if(p==='/desktop/import-list'&&req.method==='GET'){
      requireThat(this.config.mode==='server'&&this.remote?.account&&!this.switching&&!this.importing,'Sign in to the server before importing',409)
      const remote=this.remote,me=await remote.get('/api/auth/me'),profile=await remote.get('/api/personal')
      requireThat(this.remote===remote&&me.userId===remote.account&&remote.token,'Server account changed',409)
      await this.local.queue
      return json({account:me.userId,email:profile.email??'',server:remote.origin,workspaces:await listLocalNotes(this.local)})
    }
    if(p==='/desktop/import-notes'){
      requireThat(req.method==='POST'&&this.config.mode==='server'&&this.remote?.account&&!this.writes&&!this.switching&&!this.importing,'Finish signing in or saving first',409)
      const data=await req.json()
      requireThat(!this.importing&&!this.writes&&!this.switching&&this.config.mode==='server'&&this.remote?.account,'Another operation is running',409)
      requireThat(data.account===this.remote.account&&data.server===this.remote.origin,'Server account changed. Reopen the import dialog.',409)
      this.importing=true;this.importStatus=null
      try{
        await this.local.queue
        const remote=this.remote,mirror=this.mirror
        if(this.timer)clearTimeout(this.timer);this.timer=null
        if(mirror.running)await mirror.running.catch(()=>{})
        const importer=new NoteImporter(this.local,remote,path.join(this.root,'local','.import-receipts'),{pause:this.importPause,onProgress:r=>{this.importStatus=r},capture:this.config.redundant?async note=>{try{await mirror.capture(note)}catch{mirror.report('failed',{error:'The server saved the imported note, but its redundant copy failed.'})}}:undefined})
        return json(await importer.run(data.notes,data.account))
      }finally{this.importing=false;this.schedule()}
    }
    requireThat(req.method==='POST','Use POST',405)
    if(p==='/desktop/sign-in'){
      requireThat(this.config.mode==='server'&&this.remote&&!this.switching&&!this.importing,'Connect to a server first',409)
      const data=await req.json()
      requireThat(this.config.mode==='server'&&this.remote&&!this.switching&&!this.importing,'Storage location changed',409)
      requireThat(data.method==='pair'||data.method==='password'||data.method==='browser','Invalid login method')
      if(data.method==='browser')requireThat(this.browserSignIn,'Server sign-in window is not available',503)
      this.writes++
      try{
        const result=await this.remote.signIn(data,data.remember,data.method==='browser'?this.browserSignIn:undefined)
        this.schedule(1000)
        return json(result)
      }finally{this.writes--}
    }
    if(p==='/desktop/reveal'){const result=await this.reveal(this.root);requireThat(!result,'Could not open Documents folder',500);return json({ok:true})}
    if(p==='/desktop/open-note-pdf'){
      requireThat(this.config.mode==='local'&&!this.switching,'Open PDF is available for local notes',409)
      const {workspaceId,noteId}=await req.json()
      requireThat(isId(workspaceId)&&isId(noteId),'Invalid note ID')
      const run=this.local.queue.then(async()=>{
        const o=await this.local.work(workspaceId),n=o.notes.get(noteId)
        requireThat(n,'Note not found',404)
        const file=this.local.fileFor(o,n);requireThat(file,'Saved PDF not found',404)
        const result=await this.reveal(file);requireThat(!result,'Could not open saved PDF',500)
        return json({ok:true})
      })
      this.local.queue=run.catch(()=>{})
      return run
    }
    if(p==='/desktop/pdf'){
      requireThat(this.savePDF,'Desktop PDF printing is unavailable',503)
      const {html,title}=await req.json()
      requireThat(typeof title==='string'&&title.length<=120&&typeof html==='string'&&Buffer.byteLength(html)<=40*1024*1024,'PDF document is too large',413)
      return json(await this.savePDF({html,title}))
    }
    if(p==='/desktop/config'){
      requireThat(!this.switching&&!this.writes&&!this.importing,'Finish the current save first',409)
      const body=await req.json();requireThat(!this.switching&&!this.writes&&!this.importing,'Another operation is running',409);requireThat(['local','server'].includes(body.mode)&&typeof body.redundant==='boolean','Invalid storage settings')
      this.switching=true
      try{
        await this.local.queue
        const server=body.server?.trim()?originOf(body.server):''
        if(body.mode==='server'){
          requireThat(server,'Enter a server address')
          if(server!==this.config.server||this.config.mode!=='server'){
            const remote=new RemoteClient(server,this.fetchImpl),health=await remote.get('/api/health')
            requireThat(health.status==='ok'&&health.database==='connected','Server health check failed',502)
          }
        }
        const changed=body.mode!==this.config.mode||server!==this.config.server
        const reload=changed||body.redundant!==this.config.redundant
        const next={mode:body.mode,server,redundant:body.redundant}
        writeJSON(this.configFile,next);this.config=next
        if(this.timer)clearTimeout(this.timer);this.timer=null
        if(changed||!this.remote&&server)this.setRemote(server)
        if(body.redundant&&body.mode==='server')this.schedule(1000)
        return json({reload,status:this.status()})
      }finally{this.switching=false}
    }
    if(p==='/desktop/backup'){
      requireThat(this.config.mode==='server'&&this.config.redundant&&this.remote?.token,'Enable redundant notes and sign in first',409)
      void this.backup().catch(()=>{});return json(this.status(),202)
    }
    if(p==='/desktop/restore'){
      requireThat(this.config.mode==='local','Switch to local storage before restoring a backup',409)
      const {key}=await req.json()
      requireThat(!this.switching,'Another operation is running',409)
      this.switching=true
      try{await this.local.queue;return json(await restoreBackup(this.local,this.backupRoot,key))}
      finally{this.switching=false}
    }
    return json({error:'Not found'},404)
  }
}
