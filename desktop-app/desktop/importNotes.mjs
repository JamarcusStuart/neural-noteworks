import fs from 'node:fs'
import path from 'node:path'
import {ApiError,requireThat,isId,emptyDoc,mediaFile,mediaRefs,sniff,assertDoc,uuid,stamp,writeJSON} from './storage.mjs'
const limit=100
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export async function listLocalNotes(local){
  return (await local.all()).map(o=>({id:o.w.id,name:o.w.name,notes:[...o.notes.values()].map(n=>({id:n.id,title:n.title,folder:o.w.folders.find(f=>f.id===n.folderId)?.name??null}))}))
}
function mediaNodes(node,fn){
 if(node.type==='noteMedia')fn(node.attrs)
 for(const child of node.content??[])mediaNodes(child,fn)
}
function inspectFile(dir,aid,kind){
 const file=mediaFile(dir,aid),stat=fs.lstatSync(file.p)
 requireThat(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>0&&stat.size<=25*1024*1024,'A selected note has missing or unsupported media. Repair it locally before importing.',409)
 requireThat(fs.realpathSync(file.p).startsWith(fs.realpathSync(dir)+path.sep),'Media is outside the note folder',409)
 const bytes=fs.readFileSync(file.p)
 requireThat(sniff(bytes)===file.type&&file.type.startsWith(kind+'/'),'A selected note has invalid media',409)
 return file
}
export class NoteImporter{
 constructor(local,remote,receiptDir,{pause=750,capture,onProgress=()=>{}}={}){
  this.local=local;this.remote=remote;this.receiptDir=receiptDir;this.pause=pause;this.capture=capture;this.onProgress=onProgress
 }
 async plan(ids){
  requireThat(Array.isArray(ids)&&ids.length>0&&ids.length<=limit&&ids.every(isId)&&new Set(ids).size===ids.length,'Choose between 1 and 100 different notes.')
  const selected=new Set(ids),result=[]
  for(const o of await this.local.all()){
   const notes=[...o.notes.values()].filter(n=>selected.has(n.id))
   if(!notes.length)continue
   const folders=new Map(o.w.folders.map(f=>[f.id,f]))
   const keep=new Set()
   for(const n of notes){
    requireThat(selected.delete(n.id),'Duplicate local note ID',409)
    assertDoc(n.content)
    let id=n.folderId,depth=0
    while(id){
     requireThat(depth++<20&&folders.has(id),'A selected folder needs repair',409)
     keep.add(id);id=o.w.organizer?.parents?.[id]??null
    }
    const kinds=new Map()
    mediaNodes(n.content,a=>{requireThat(!kinds.has(a.attachmentId)||kinds.get(a.attachmentId)===a.kind,'Invalid media');kinds.set(a.attachmentId,a.kind)})
    for(const [aid,kind] of kinds)inspectFile(this.local.mediaDir(o,n.id),aid,kind)
   }
   result.push({o,notes,folders:[...keep].map(id=>folders.get(id))})
  }
  requireThat(!selected.size,'Some selected notes no longer exist',409)
  return result
 }
 async run(ids,expectedAccount){
  const remote=this.remote,epoch=remote.epoch
  const check=()=>requireThat(remote.epoch===epoch&&remote.token&&remote.account===expectedAccount,'Server account changed. Import stopped.',409)
  requireThat(isId(expectedAccount),'Sign in before importing',401)
  const me=await remote.get('/api/auth/me')
  requireThat(me.authenticated&&me.userId===expectedAccount,'Server account changed. Reopen the import dialog.',409)
  remote.account=me.userId
  const plan=await this.plan(ids)
  check()
  const receipt={id:uuid(),origin:remote.origin,account:me.userId,startedAt:stamp(),state:'running',total:ids.length,completed:0,workspaces:[],error:''}
  const file=path.join(this.receiptDir,receipt.id+'.json')
  const update=()=>{writeJSON(file,receipt);this.onProgress(structuredClone(receipt))}
  update()
  const send=async(route,method,body)=>{
   check()
   let response
   try{response=await remote.request(route,{method,...(body===undefined?{}:body instanceof FormData?{body}:{headers:{'content-type':'application/json'},body:JSON.stringify(body)})})}
   catch(e){throw new ApiError(503,'Connection interrupted. The server may have saved part of this import; check the new workspace before retrying.')}
   check()
   if(!response.ok)throw new ApiError(response.status,'Server refused an import operation (HTTP '+response.status+').')
   const data=await response.json().catch(()=>{throw new ApiError(502,'Unexpected server response during import.')})
   await delay(this.pause);check()
   return data
  }
  const newNotes=new Map()
  try{
   for(const {o,notes,folders} of plan){
    // Distinct destination; never merge into or replace existing server notes.
    const name=o.w.name.slice(0,92)+' — Imported '+receipt.id.slice(0,8)
    const entry={name,local:o.w.id,id:null,notes:[]}
    receipt.workspaces.push(entry);update()
    const {workspace}=await send('/api/workspaces','POST',{name})
    requireThat(isId(workspace?.id),'Invalid workspace response',502)
    entry.id=workspace.id;update()
    const base='/api/workspaces/'+entry.id,folderMap=new Map(),noteMap=new Map()
    for(const f of folders){
     const {folder}=await send(base+'/folders','POST',{name:f.name,color:f.color})
     requireThat(isId(folder?.id),'Invalid folder response',502);folderMap.set(f.id,folder.id)
    }
    for(const n of notes){
     const content=structuredClone(n.content),refs=mediaRefs(content)
     const created=await send(base+'/notes','POST',{title:n.title,color:n.color,folderId:folderMap.get(n.folderId)??null,content:refs.length?emptyDoc():content})
     let note=created.note
     requireThat(isId(note?.id)&&note.workspaceId===entry.id,'Invalid note response',502)
     const row={local:n.id,id:note.id,title:n.title,complete:false};entry.notes.push(row);update()
     const noteBase=base+'/notes/'+note.id
     if(refs.length){
      const remap=new Map(),kinds=new Map()
      mediaNodes(content,a=>kinds.set(a.attachmentId,a.kind))
      for(const aid of refs){
       const kind=kinds.get(aid),f=inspectFile(this.local.mediaDir(o,n.id),aid,kind),form=new FormData()
       form.append('file',new Blob([fs.readFileSync(f.p)],{type:f.type}),path.basename(f.p))
       const {attachment}=await send(noteBase+'/attachments'+(kind==='video'?'?kind=video':''),'POST',form)
       requireThat(isId(attachment?.id)&&attachment.kind===kind,'Invalid attachment response',502)
       remap.set(aid,attachment.id)
      }
      mediaNodes(content,a=>{a.attachmentId=remap.get(a.attachmentId)})
      note=(await send(noteBase,'PATCH',{content})).note
      requireThat(note?.id===row.id&&note.workspaceId===entry.id,'Invalid saved note response',502)
     }
     row.complete=true;noteMap.set(n.id,note.id);newNotes.set(n.id,note.id)
     receipt.completed++;update()
     if(this.capture)await this.capture(note)
    }
    for(const l of o.w.links??[]){
     if(noteMap.has(l.source)&&noteMap.has(l.target))await send(base+'/links','POST',{sourceId:noteMap.get(l.source),targetId:noteMap.get(l.target)})
    }
    const org=o.w.organizer
    if(org){
     const parents=Object.fromEntries(Object.entries(org.parents??{}).filter(([a,b])=>folderMap.has(a)&&folderMap.has(b)).map(([a,b])=>[folderMap.get(a),folderMap.get(b)]))
     const stars=(org.stars??[]).filter(id=>noteMap.has(id)).map(id=>noteMap.get(id))
     // Copy explicit membership only: do not import rules that could select
     // unapproved notes later or unrelated collection descriptions.
     const groups=(org.groups??[]).map(g=>({id:uuid(),name:g.name,members:g.members.filter(id=>noteMap.has(id)).map(id=>noteMap.get(id)),query:'',days:0})).filter(g=>g.members.length)
     if(Object.keys(parents).length||stars.length||groups.length)await send(base+'/organizer','PUT',{revision:0,parents,stars,groups})
    }
   }
   for(const l of this.local.index.bridges??[]){
    if(newNotes.has(l.a)&&newNotes.has(l.b))await send('/api/atlas/note-links','PUT',{a:newNotes.get(l.a),b:newNotes.get(l.b),connected:true})
   }
   receipt.state='complete';receipt.finishedAt=stamp();update()
  }catch(e){
   receipt.state='partial';receipt.error=e instanceof ApiError?e.message:'Import interrupted. Check the new workspaces before retrying.';update()
  }
  return receipt
 }
}
