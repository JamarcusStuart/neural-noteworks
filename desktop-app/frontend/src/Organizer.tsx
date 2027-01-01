import {useEffect,useState,useRef,useMemo} from 'react'
import {Folder,Layers,Star,FileText,Clock,Plus,Search,LayoutGrid,List,Network,ChevronRight,Pencil,Trash2} from 'lucide-react'
import ForceGraph2D from 'react-force-graph-2d'
import './Organizer.css'
import {addMembers,dragNotes,readNotes,NOTE_DRAG,isSmart,type Group,type OrganizerData as Data} from './collectionMembership'

type Dir={id:string|null,name:string,color:string}
type Note={id:string,name:string,color:string,folderId:string|null}
type End=string|{id:string}
type Edge={source:End,target:End}
type Props={
 inbox?:()=>void,
 folders:Dir[],nodes:Note[],links:Edge[],collections:boolean,initial:string,path:string,
 request:<T>(path:string,init?:RequestInit)=>Promise<T>,open:(id:string)=>void,
 create:()=>void,createNote:(group:Group)=>void,edit:(d:Dir)=>void,run:(fn:()=>Promise<void>)=>Promise<unknown>,
 flush:()=>Promise<boolean>,moved:(ids:string[],folder:string|null,color:string)=>void
}
const end=(e:End)=>typeof e==='string'?e:e.id
const toggle=(list:string[],id:string)=>list.includes(id)?list.filter(i=>i!==id):[...list,id]
function LocalGraph({notes,links,open}:{notes:Note[],links:Edge[],open:Props['open']}){
 const host=useRef<HTMLDivElement>(null)
 const [width,setWidth]=useState(0)
 const graph=useMemo(()=>{
  const ids=new Set(notes.map(n=>n.id))
  return {nodes:notes.map(({id,name,color})=>({id,name,color})),links:links.map(l=>({source:end(l.source),target:end(l.target)})).filter(l=>ids.has(l.source)&&ids.has(l.target))}
 },[notes,links])
 useEffect(()=>{const ro=new ResizeObserver(entries=>setWidth(entries[0]?.contentRect.width??0));if(host.current)ro.observe(host.current);return ()=>ro.disconnect()},[])
 return <div ref={host}>{width>0&&<ForceGraph2D width={width} height={410} graphData={graph} linkColor={()=>'#90909888'} nodeLabel={()=>''} onNodeClick={n=>open(String(n.id))}
 nodeCanvasObjectMode={()=>'after'} nodeCanvasObject={(n,c)=>{c.fillStyle=getComputedStyle(host.current!).getPropertyValue('--text');c.font='4px system-ui';c.textAlign='center';c.fillText(String((n as {name?:string}).name??"").slice(0,30),n.x??0,(n.y??0)+10)}}/>}</div>
}

export default function Organizer(p:Props){
 const {collections:coll,nodes,path,request}=p
 const [data,set]=useState<Data>(),[error,fail]=useState(''),[busy,wait]=useState(false)
 const [scope,go]=useState(''),[search,find]=useState(''),[mode,view]=useState('List'),[sort,order]=useState('Name')
 const [selected,select]=useState<string[]>(()=>p.initial?[p.initial]:[])
 const [draft,change]=useState<Group>(),[reload,retry]=useState(0)
 const drag=useRef<string[]>([])
 const [picker,setPicker]=useState(false),[pickerSearch,setPickerSearch]=useState(''),[pending,setPending]=useState<string[]>([])
 const [over,setOver]=useState('')
 const locked=useRef(false)
 useEffect(()=>{
  let live=true
  fail('');set(undefined)
  request<Data>(path).then(d=>{if(live)set(d)}).catch(e=>{if(live)fail(e.message)})
  return ()=>{live=false}
 },[path,request,reload])
 const dirs=p.folders.filter((d):d is Dir & {id:string}=>!!d.id)
 const current=dirs.find(d=>d.id===scope)
 const group=data?.groups.find(g=>g.id===scope)
 const time=(n:Note)=>Date.parse(data?.times[n.id]??'')||0
 const auto=isSmart
 const matches=(g:Group,n:Note)=>auto(g)?n.name.toLowerCase().includes(g.query.toLowerCase())&&(!g.days||time(n)>=Date.now()-g.days*86400000):g.members.includes(n.id)
 const trails=(id:string)=>{
  const chain:string[]=[]
  while(id&&!chain.includes(id)){chain.unshift(id);id=data?.parents[id]??''}
  return chain
 }
 const label=(id:string)=>dirs.find(d=>d.id===id)?.name??'Outside folders'
 const sub=(id:string)=>nodes.filter(n=>n.folderId===id).length
 const known=new Set(nodes.map(n=>n.id))
 const ids=selected.filter(id=>known.has(id))
 function enter(id:string){go(id);find('');select([]);change(undefined);setPicker(false);setPickerSearch('');setPending([]);order(id==='recent'?'Modified':'Name')}
 function task(fn:()=>Promise<void>){
  if(locked.current)return
  locked.current=true;wait(true);fail('')
  void p.run(fn).catch(e=>fail(e.message)).finally(()=>{locked.current=false;wait(false)})
 }
 function save(delta:Partial<Data>,done?:()=>void){
  if(!data)return
  const {times,...next}={...data,...delta}
  const live=new Set(nodes.map(n=>n.id))
  next.stars=next.stars.filter(id=>live.has(id))
  next.groups=next.groups.map(g=>({...g,members:g.members.filter(id=>live.has(id))}))
  task(async()=>{
   const r=await request<{revision:number}>(path,{method:'PUT',body:JSON.stringify(next)})
   set({...next,times,revision:r.revision});done?.()
  })
 }
 function move(list:string[],folder:string){
  if(!list.length||!data)return
  task(async()=>{
   if(!await p.flush())throw Error('Save pending notes before moving them.')
   const r=await request<{color:string}>(path+'/move',{method:'POST',body:JSON.stringify({notes:list,folder:folder||null})})
   p.moved(list,folder||null,r.color);select([])
   set({...data,times:{...data.times,...Object.fromEntries(list.map(id=>[id,new Date().toISOString()]))}})
  })
 }
 const notice=error&&<div role="alert">{error} <button onClick={()=>retry(reload+1)}>Reload</button></div>
 if(!data)return <div className="org">{notice||'Loading…'}</div>
 const term=search.trim().toLowerCase()
 const shown=nodes.filter(n=>(!scope|| (group?matches(group,n):scope==='stars'?data.stars.includes(n.id):scope==='recent'?time(n)>Date.now()-7*86400000:scope==='loose'?!n.folderId:n.folderId===scope))&&n.name.toLowerCase().includes(term))
 .sort((a,b)=>sort==='Modified'?time(b)-time(a):a.name.localeCompare(b.name,undefined,{numeric:true}))
 const title=coll?'Collections':'Folders'
 const special:Record<string,string>={stars:'Favorites',recent:'Last 7 days',loose:'Outside folders'}
 const choices=dirs.slice().sort((a,b)=>a.name.localeCompare(b.name))
 const star=(id:string)=><button aria-label="Favorite" aria-pressed={data.stars.includes(id)} disabled={busy} onClick={()=>save({stars:toggle(data.stars,id)})}><Star size={15} fill={data.stars.includes(id)?'currentColor':'none'}/></button>
 const add=(id:string,list:string[])=>{
  if(!list.length||busy)return
  save({groups:addMembers(data.groups,id,list)},()=>{select([]);setPending([])})
 }
 const collectionDrop=(id:string)=>({
  onDragOver:(e:React.DragEvent)=>{if(!busy&&Array.from(e.dataTransfer.types).includes(NOTE_DRAG)){e.preventDefault();e.dataTransfer.dropEffect='copy';setOver(id)}},
  onDragLeave:(e:React.DragEvent)=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))setOver('')},
  onDrop:(e:React.DragEvent)=>{e.preventDefault();e.stopPropagation();setOver('');add(id,readNotes(e.dataTransfer,path,known));drag.current=[]}
 })
 const drop=(id:string)=>({onDragOver:(e:React.DragEvent)=>{if(drag.current.length)e.preventDefault()},onDrop:(e:React.DragEvent)=>{e.preventDefault();move(drag.current,id);drag.current=[]}})
 return <div className="org"><div className="org-inner">
 <header><button onClick={()=>enter('')}>{title}</button>
 {scope&&(current?trails(scope):[scope]).map(id=><span key={id}><ChevronRight size={14}/><button onClick={()=>enter(id)}>{special[id]??group?.name??label(id)}</button></span>)}
 <div style={{flex:1}}/>
 {!coll&&p.inbox&&<button onClick={p.inbox}>From friends</button>}
 {current&&<><button onClick={()=>p.edit(current)}><Pencil size={14}/> Edit folder</button>
 <select aria-label="Parent folder" disabled={busy} value={data.parents[scope]??''} onChange={e=>{const parents={...data.parents};if(e.target.value)parents[scope]=e.target.value;else delete parents[scope];save({parents})}}>
 <option value="">Top level</option>{choices.filter(d=>!trails(d.id).includes(scope)).map(d=><option key={d.id} value={d.id}>Inside {d.name}</option>)}</select></>}
 {group&&!auto(group)&&<><button className="org-new" aria-expanded={picker} onClick={()=>{setPicker(v=>!v);setPending([])}}><Plus size={15}/> Add notes</button><button onClick={()=>p.createNote(group)}><FileText size={15}/> New note</button></>}
 {group&&<><button onClick={()=>change(group)}><Pencil size={14}/> Edit</button><button title="Delete collection" onClick={()=>{if(confirm('Delete this collection? All notes will stay in place.'))save({groups:data.groups.filter(g=>g!==group)},()=>enter(''))}}><Trash2 size={15}/></button></>}
 {(!scope||!coll)&&<button className="org-new" onClick={()=>coll?change({id:crypto.randomUUID(),name:'',query:'',days:0,members:ids}):p.create()}><Plus size={15}/>{coll?'New collection':'New folder'}</button>}
 </header>
 {notice}
 {draft&&<form onSubmit={e=>{e.preventDefault();const g={...draft,name:draft.name.trim(),query:draft.query.trim()};if(!g.name)return;save({groups:[...data.groups.filter(v=>v.id!==g.id),g]},()=>enter(g.id))}}>
 <input autoFocus required maxLength={100} placeholder="Collection name" value={draft.name} onChange={e=>change({...draft,name:e.target.value})}/>
 <input placeholder="Title contains (optional)" maxLength={120} value={draft.query} onChange={e=>change({...draft,query:e.target.value})}/>
 <select value={draft.days} aria-label="Modified within" onChange={e=>change({...draft,days:+e.target.value})}>{[0,1,7,30,90].map(d=><option key={d} value={d}>{d?'Last '+d+' days':'Any time'}</option>)}</select>
 <button disabled={busy} className="org-new">Save</button><button type="button" onClick={()=>change(undefined)}>Cancel</button>
 <small>{auto(draft)?'Automatic collection · matching notes appear as they change.':'Manual collection · '+draft.members.length+' selected notes. Select notes in Collections to add more.'}</small></form>}
 <div className="org-tools"><label><Search size={15}/><input placeholder="Search by name" value={search} onChange={e=>find(e.target.value)}/></label>
 <select aria-label="Sort notes" value={sort} onChange={e=>order(e.target.value)}><option>Name</option><option>Modified</option></select>
 {[List,LayoutGrid,Network].map((Icon,i)=>{const m=['List','Cards','Graph'][i]!;return <button key={m} title={m} aria-pressed={mode===m} onClick={()=>view(m)}><Icon size={16}/></button>})}</div>
 {coll&&!scope&&data.groups.some(g=>!auto(g))&&<p className="org-drag-hint">Drag notes onto a collection to add them.</p>}
 <div className="org-grid">
 {coll&&!scope&&[...Object.entries(special),...data.groups.map(g=>[g.id,g.name] as const)].map(([id,name])=>{
 const g=data.groups.find(x=>x.id===id)
 return <button key={id} className={over===id?"org-drop-active":undefined} {...(g&&!auto(g)?collectionDrop(id):{})} onClick={()=>enter(id)}>{id==='stars'?<Star/>:id==='recent'?<Clock/>:id==='loose'?<FileText/>:<Layers/>}<b>{name}</b><small>{g?(auto(g)?'Smart · ':'')+nodes.filter(n=>matches(g,n)).length:''}</small></button>})}
 {!coll&&(!scope&&<button {...drop('')} onClick={()=>enter('loose')}><FileText/><b>Outside folders</b><small>{nodes.filter(n=>!n.folderId).length}</small></button>)}
 {!coll&&scope!=='loose'&&choices.filter(d=>(term&&!scope||(data.parents[d.id]??'')===scope)&&d.name.toLowerCase().includes(term)).map(d=><button key={d.id} {...drop(d.id)} onClick={()=>enter(d.id)}><Folder style={{color:d.color}}/><b>{d.name}</b><small>{sub(d.id)}</small></button>)}
 </div>
 {group&&!auto(group)&&<div className={'org-drop-zone'+(over===group.id?' org-drop-active':'')} {...collectionDrop(group.id)}>
 <Layers size={17}/> <span>Drop notes here to add to {group.name}</span><button onClick={()=>setPicker(v=>!v)}>{picker?'Hide note picker':'Browse notes'}</button></div>}
 {group&&auto(group)&&<p>This smart collection updates automatically based on its rules.</p>}
 {group&&!auto(group)&&picker&&<section className="org-pick-panel">
 <div className="org-tools"><strong>Add existing notes</strong><label><Search size={15}/><input placeholder="Search all workspace notes" aria-label="Search workspace notes" value={pickerSearch} onChange={e=>setPickerSearch(e.target.value)}/></label><button disabled={!pending.length||busy} className="org-new" onClick={()=>add(group.id,pending)}>Add {pending.length||''} selected</button></div>
 <div className="org-pick-list">
 {nodes.filter(n=>!group.members.includes(n.id)&&n.name.toLowerCase().includes(pickerSearch.toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name)).map(n=><div key={n.id} className="org-row" draggable onDragStart={e=>dragNotes(e.dataTransfer,path,pending.includes(n.id)?pending:[n.id],n.name)} onDragEnd={()=>setOver('')}>
 <label><input type="checkbox" checked={pending.includes(n.id)} onChange={()=>setPending(old=>toggle(old,n.id))}/><FileText size={15} style={{color:n.color}}/><b>{n.name}</b><small>{label(n.folderId??'')}</small></label><button disabled={busy} title={'Add '+n.name} onClick={()=>add(group.id,[n.id])}><Plus size={15}/></button></div>)}
 {!nodes.some(n=>!group.members.includes(n.id)&&n.name.toLowerCase().includes(pickerSearch.toLowerCase()))&&<p>No more matching notes.</p>}
 </div></section>}
 <div className="org-tools"><strong>{scope?'Notes':'All notes'} · {shown.length}</strong>
 <button onClick={()=>select(ids.length?[]:shown.map(n=>n.id))}>{ids.length?'Clear '+ids.length:'Select all'}</button>
 {ids.length>0&&<><select disabled={busy} value="" onChange={e=>move(ids,e.target.value==='root'?'':e.target.value)}><option disabled value="">Move to…</option><option value="root">Outside folders</option>{choices.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>
 <select disabled={busy} value="" onChange={e=>{const target=e.target.value;add(target,ids)}}><option value="" disabled>Add to collection…</option>{data.groups.filter(g=>!auto(g)).map(g=><option value={g.id} key={g.id}>{g.name}</option>)}</select>
 {ids.length===1&&star(ids[0]!)}
 {group&&!auto(group)&&<button onClick={()=>save({groups:data.groups.map(g=>g===group?{...g,members:g.members.filter(id=>!ids.includes(id))}:g)},()=>select([]))}>Remove from collection</button>}</>}
 {busy&&<small>Saving…</small>}</div>
 {!shown.length?<p>{term?'No matching notes.':group&&!auto(group)?'Add existing notes or create a new note in this collection.':'No notes here yet.'}</p>:mode==='Graph'?<LocalGraph notes={shown} links={p.links} open={p.open}/>:<div className={mode==='Cards'?'org-grid cards':''}>
 {shown.map(n=><div key={n.id} className="org-row" draggable onDragStart={e=>{drag.current=ids.includes(n.id)?ids:[n.id];dragNotes(e.dataTransfer,path,drag.current,n.name)}} onDragEnd={()=>{drag.current=[];setOver('')}}>
 <input type="checkbox" aria-label={'Select '+n.name} checked={ids.includes(n.id)} onChange={()=>select(toggle(ids,n.id))}/>
 <button onClick={()=>p.open(n.id)}><FileText size={16} style={{color:n.color}}/><b>{n.name}</b></button><small>{label(n.folderId??'')}</small>{star(n.id)}</div>)}</div>}
 </div></div>
}
