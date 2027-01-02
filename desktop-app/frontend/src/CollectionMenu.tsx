import {useEffect,useRef,useState} from 'react'
import {Layers,Search,X} from 'lucide-react'
import {isSmart,saveGroups,setMemberships,type OrganizerData,type Request} from './collectionMembership'
import './Organizer.css'
type Props={id:string,name:string,path:string,request:Request,run:(fn:()=>Promise<void>)=>Promise<unknown>}
export default function CollectionMenu({id,name,path,request,run}:Props){
 const dialog=useRef<HTMLDialogElement>(null)
 const trigger=useRef<HTMLButtonElement>(null)
 const live=useRef(false)
 const lock=useRef(false)
 const [data,setData]=useState<OrganizerData>()
 const [selected,setSelected]=useState<string[]>([])
 const [search,setSearch]=useState('')
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
 async function load(){
  setData(undefined);setError('');setSearch('')
  try{
   const data=await request<OrganizerData>(path)
   if(!live.current||!dialog.current?.open)return
   setData(data);setSelected(data.groups.filter(g=>!isSmart(g)&&g.members.includes(id)).map(g=>g.id))
  }catch(e){if(live.current)setError(e instanceof Error?e.message:'Could not load collections')}
 }
 function close(){if(!lock.current){dialog.current?.close();trigger.current?.focus()}}
 async function save(){
  if(!data||lock.current)return
  lock.current=true;setBusy(true);setError('')
  try{
   await run(async()=>{
    if(!Object.hasOwn(data.times,id))throw Error('Note is no longer available.')
    await saveGroups(request,path,data,setMemberships(data.groups,id,selected))
    if(live.current){dialog.current?.close();trigger.current?.focus()}
   })
  }catch(e){if(live.current)setError(e instanceof Error?e.message:'Could not save collections')}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 const groups=data?.groups.filter(g=>!isSmart(g))??[]
 return <>
  <button ref={trigger} type="button" className="icon-button nn-collection-trigger" title="Add to collection" aria-label="Add to collection" onClick={()=>{dialog.current?.showModal();void load()}}><Layers size={16}/> <span>Collections</span></button>
  <dialog ref={dialog} className="nn-collection-dialog" onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===dialog.current)close()}}>
   <div className="nn-collection-body">
    <header><div><strong>Add to collections</strong><small>{name}</small></div><button type="button" aria-label="Close" disabled={busy} onClick={close}><X size={17}/></button></header>
    {error&&<p role="alert">{error} <button disabled={busy} onClick={()=>void load()}>Reload</button></p>}
    {!data&&!error&&<p>Loading collections…</p>}
    {data&&<><label className="nn-collection-search"><Search size={15}/><input aria-label="Search collections" placeholder="Search collections" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    <div className="nn-collection-options">
     {groups.filter(g=>g.name.toLowerCase().includes(search.toLowerCase())).map(g=><label key={g.id}><Layers size={16}/><span>{g.name}</span><input type="checkbox" checked={selected.includes(g.id)} disabled={busy} onChange={e=>setSelected(old=>e.target.checked?[...old,g.id]:old.filter(v=>v!==g.id))}/></label>)}
     {!groups.length&&<p>Create a manual collection in the Collections page first.</p>}
     {!!groups.length&&!groups.some(g=>g.name.toLowerCase().includes(search.toLowerCase()))&&<p>No matching collections.</p>}
    </div>
    <footer><small>{selected.length} selected</small><button onClick={close} disabled={busy}>Cancel</button><button className="nn-collection-primary" disabled={busy||!groups.length} onClick={()=>void save()}>{busy?'Saving…':'Save'}</button></footer></>}
   </div>
  </dialog>
 </>
}
