import {useState,useRef,useEffect,type ReactNode} from 'react'
import {Users,ArrowLeft,Inbox,Folder,Send,Copy,UserPlus,X,FileText,Trash2,RefreshCw,Paperclip} from 'lucide-react'
import RichTextEditor from './RichTextEditor'
import type {NoteContent} from './noteContent'
import './Friends.css'

type Pair={id:string;peer:string;name:string|null;accepted:boolean;incoming:boolean;photo:boolean}
type Item={id:string;title:string;sender:string;byline:string;bundle:string;folder:string|null;sent:string;rev:number;imported:string|null}
type Space={id:string;name:string}
type Entry=Space&{workspace:string}
type Data={code:string;name:string;pairs:Pair[];inbox:Item[];spaces:Space[];folders:Entry[];notes:Entry[]}
type Message={key:string;mine:boolean;body:string;sent:string}
type Draft={title:string;content:NoteContent;rev:number}
type Added={id:string;name:string;content:NoteContent;color:string;folderId:string|null;group:string}
type Props={initial:string;workspace:string;back:()=>void;added:(note:Added)=>void;request:<T>(path:string,init?:RequestInit)=>Promise<T>}
const when=(s:string)=>new Date(s).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
function Avatar({pair,name}:{pair?:Pair;name:string}){
 return <span className="fr-avatar">{pair?.photo?<img loading="lazy" alt="" src={'/api/friends/photo/'+pair.peer}/>:name.slice(0,1).toUpperCase()}</span>
}
function Modal({children,close,wide=false}:{children:ReactNode;close:()=>void;wide?:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[])
 return <dialog ref={ref} className={'fr-modal'+(wide?' fr-wide':'')} aria-label={wide?'Edit received note':'Friends'} onCancel={e=>{e.preventDefault();close()}}>{children}</dialog>
}
export default function Friends({initial,workspace,back,request,added}:Props){
 const [tab,view]=useState(initial),[data,set]=useState<Data>(),[code,input]=useState('')
 const [pair,select]=useState(''),[messages,history]=useState<Message[]>([]),[text,write]=useState('')
 const [busy,wait]=useState(false),[error,fail]=useState(''),[notice,say]=useState('')
 const [dialog,show]=useState(''),[item,choose]=useState<Item>(),[draft,edit]=useState<Draft>()
 const [space,destination]=useState(workspace),[folder,place]=useState(''),[source,pick]=useState('')
 const [kind,mode]=useState('note'),[query,find]=useState(''),[group,expand]=useState('')
 const [page,turn]=useState(''),[next,move]=useState<string[]>([])
 const dirty=useRef(false),thread=useRef<HTMLDivElement>(null)
 const post=<T,>(body:object)=>request<T>('/api/friends',{method:'POST',body:JSON.stringify(body)})
 const friends=data?.pairs.filter(p=>p.accepted)??[]
 const active=friends.find(p=>p.id===pair)
 const requests=data?.pairs.filter(p=>!p.accepted)??[]
 const reload=async()=>{
  const d=await post<Data>({op:'list'})
  if(pair&&!d.pairs.some(p=>p.accepted&&p.id===pair))reset()
  set(d)
  select(old=>d.pairs.some(p=>p.accepted&&p.id===old)?old:d.pairs.find(p=>p.accepted)?.id??'')
 }
 async function run(task:()=>Promise<void>){
  if(busy)return
  wait(true);fail('');say('')
  try{await task()}catch(e){fail(e instanceof Error?e.message:'Please retry.')}finally{wait(false)}
 }
 useEffect(()=>{void run(reload)},[])
 useEffect(()=>{
  const warn=(e:BeforeUnloadEvent)=>{if(dirty.current){e.preventDefault();e.returnValue=true}}
  window.addEventListener('beforeunload',warn)
  return ()=>window.removeEventListener('beforeunload',warn)
 },[])
 const chatVersion=useRef(0)
 useEffect(()=>{
  history([])
  if(!pair||tab!=='Friends')return
  let live=true
  async function load(){
   const version=++chatVersion.current
   try{
    const rows=await post<Message[]>({op:'chat',pair,before:page||undefined})
    if(live&&version===chatVersion.current)history(rows)
   }catch{if(live)fail('Chat unavailable. Refresh your friends list.')}
  }
  void load()
  const timer=setInterval(()=>{if(!document.hidden&&!page)void load()},8000)
  return ()=>{live=false;clearInterval(timer)}
 },[pair,page,tab])
 const last=messages.at(-1)?.key
 useEffect(()=>{if(thread.current&&!page)thread.current.scrollTop=thread.current.scrollHeight},[last,page])
 const reset=()=>{turn('');move([]);write('');history([])}
 const close=()=>{
  if(busy||(dirty.current&&!confirm('Discard your unsaved changes?')))return
  dirty.current=false;show('');fail('')
 }
 function open(type:string,n?:Item){
  destination(workspace);place('');pick('');mode('note');choose(n);fail('');say('')
  if(type==='edit'&&n)void run(async()=>{edit(await post<Draft>({op:'read',id:n.id}));show(type)})
  else show(type)
 }
 function act(body:object,status:string){
  void run(async()=>{await post(body);dirty.current=false;show('');say(status);input('');await reload()})
 }
 async function send(share:boolean){
  if(!active)return
  await post(share?{op:'share',pair,kind,source}:{op:'message',pair,text})
  if(!share)write('')
  show('');turn('');move([])
  if(share)say('Copy sent to '+active.name+'.')
  const token=++chatVersion.current
  const rows=await post<Message[]>({op:'chat',pair})
  if(token===chatVersion.current)history(rows)
 }
 const alert=error?<div role="alert" className="fr-error">{error}</div>:notice?<div role="status" className="fr-success">{notice}</div>:null
 if(!data)return <div className="fr"><div className="fr-wrap">{alert??'Loading friends…'} <button className="fr-btn" onClick={back}>Back</button><button className="fr-btn" disabled={busy} onClick={()=>void run(reload)}>Retry</button></div></div>
 const matches=(s:string)=>s.toLowerCase().includes(query.trim().toLowerCase())
 const incoming=data.inbox.filter(n=>!n.imported)
 const folders=new Map<string,Item[]>()
 for(const n of incoming)if(n.folder)folders.set(n.bundle,[...(folders.get(n.bundle)??[]),n])
 const list=tab==='Folders'?(group?folders.get(group)??[]:[]):tab==='Added'?data.inbox.filter(n=>n.imported):incoming
 const visible=list.filter(n=>matches([n.title,n.byline,n.folder].join(' ')))
 const choices=(kind==='note'?data.notes:data.folders).filter(n=>n.workspace===space)
 const spaces=<select aria-label="Workspace" value={space} onChange={e=>{destination(e.target.value);place('');pick('')}}>{data.spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
 const dismiss=<button className="fr-btn" disabled={busy} aria-label="Close" onClick={close}><X size={16}/></button>
 function sender(n:Item){
  const p=friends.find(p=>p.peer===n.sender)
  return <span className="fr-row"><Avatar pair={p} name={n.byline}/><span>{n.byline}<small>{when(n.sent)}</small></span></span>
 }
 return <section className="fr">
 <header className="fr-row"><button className="fr-btn" onClick={back} aria-label="Back"><ArrowLeft size={17}/></button>
 <button className="fr-btn" aria-pressed={tab==='Friends'} onClick={()=>{view('Friends');void run(reload)}}><Users size={16}/> Friends {requests.filter(p=>p.incoming).length||''}</button>
 <button className="fr-btn" aria-pressed={tab!=='Friends'} onClick={()=>{view('Notes');find('');expand('');void run(reload)}}><Inbox size={16}/> From friends · {incoming.length}</button>
 <button className="fr-btn fr-push" title="Refresh" aria-label="Refresh" disabled={busy} onClick={()=>void run(reload)}><RefreshCw size={15}/></button>
 <button className="fr-btn fr-primary" onClick={()=>open('invite')}><UserPlus size={16}/> Add friend</button></header>
 {!dialog&&alert}
 {tab==='Friends'?<div className="fr-grid">
 <aside>
 <small>Requests</small>
 {!requests.length&&<p>No pending requests</p>}
 {requests.map(p=><div className="fr-request" key={p.id}><strong>{p.name||'Unavailable'}</strong><small>{p.incoming?'Wants to connect':'Request sent'}</small>
 {p.incoming&&<button disabled={busy} className="fr-btn fr-primary" onClick={()=>act({op:'accept',pair:p.id},'Friend added.')}>Accept</button>}
 <button disabled={busy} className="fr-btn" onClick={()=>act({op:'remove',pair:p.id},'Request removed.')}>{p.incoming?'Decline':'Cancel'}</button></div>)}
 <small>Friends · {friends.length}</small>
 {friends.map(p=><button className="fr-btn fr-peer" key={p.id} disabled={busy} aria-pressed={pair===p.id} onClick={()=>{if(pair!==p.id){select(p.id);reset();fail('');say('')}}}><Avatar pair={p} name={p.name??'?'}/>{p.name||'Unavailable'}</button>)}
 </aside>
 {active?<div className="fr-chat" key={pair}>
 <div className="fr-row"><Avatar name={active.name??'?'} pair={active}/><strong>{active.name||'Unavailable'}</strong>
 <button className="fr-btn fr-push" disabled={busy} onClick={()=>{if(confirm('Remove this friend and delete chat history for both people? Delivered notes will stay.')){reset();act({op:'remove',pair},'Friend removed.')}}}>Remove friend</button></div>
 <div className="fr-thread" ref={thread}>
 {messages.length===80&&<button className="fr-btn" onClick={()=>{move([...next,page]);turn(messages[0].key)}}>Earlier messages</button>}
 {!messages.length&&<p>{page?'No earlier messages.':'Start a conversation or share a note.'}</p>}
 {messages.map(m=><div key={m.key} className={m.mine?'fr-mine':'fr-theirs'}>{m.body}<small>{when(m.sent)}</small></div>)}
 {page&&<button className="fr-btn" onClick={()=>{turn(next.at(-1)??'');move(next.slice(0,-1))}}>Newer messages</button>}
 </div>
 <form className="fr-row" onSubmit={e=>{e.preventDefault();if(text.trim())void run(()=>send(false))}}>
 <button type="button" className="fr-btn" disabled={busy} onClick={()=>open('share')}><Paperclip size={16}/> Share</button>
 <input placeholder="Write a message…" aria-label="Message" disabled={busy} value={text} maxLength={2000} onChange={e=>write(e.target.value)}/>
 <button className="fr-btn fr-primary" disabled={busy||!text.trim()} aria-label="Send message"><Send size={16}/></button></form>
 </div>:<div className="fr-empty"><Users size={34}/><h2>Study together</h2><p>Exchange a friend code with someone on this server to send messages, notes and folders.</p><button className="fr-btn fr-primary" onClick={()=>open('invite')}>Add a friend</button></div>}
 </div>:<div className="fr-wrap">
 <h2>From friends</h2><p>These are your private copies. Only notes you add to a workspace appear in your graph.</p>
 <div className="fr-row">{['Notes','Folders','Added'].map(t=><button key={t} className="fr-btn" aria-pressed={tab===t} onClick={()=>{view(t);expand('');find('')}}>{t}</button>)}<input className="fr-push" aria-label="Search inbox" placeholder="Search title or sender" value={query} onChange={e=>find(e.target.value)}/></div>
 {tab==='Folders'&&!group?<>{![...folders.values()].some(b=>matches(b[0].folder+' '+b[0].byline))&&<p>No matching folders.</p>}
 {[...folders.entries()].map(([key,b])=>matches(b[0].folder+' '+b[0].byline)&&<button key={key} className="fr-btn fr-peer" onClick={()=>{expand(key);find('')}}><Folder size={19}/>{b[0].folder} · {b.length}<span className="fr-push">{sender(b[0])}</span></button>)}</>:<>
 {tab==='Folders'&&<button className="fr-btn" onClick={()=>{expand('');find('')}}><ArrowLeft size={14}/> Folders / {list[0]?.folder}</button>}
 {!visible.length&&<p>No matching notes.</p>}
 {visible.map(n=><div key={n.id} className="fr-row fr-note"><FileText size={18}/><div className="fr-title">{n.title}<small>{n.folder}</small></div>{sender(n)}
 {!n.imported&&<><button className="fr-btn" onClick={()=>open('edit',n)}>Edit</button><button className="fr-btn fr-primary" onClick={()=>open('import',n)}>Add to your workspace</button></>}
 <button className="fr-btn" disabled={busy} aria-label="Discard inbox copy" title="Discard inbox copy" onClick={()=>{if(confirm('Discard only this inbox copy?'))act({op:'discard',id:n.id,rev:n.rev},'Copy removed.')}}><Trash2 size={15}/></button></div>)}
 </>}</div>}
 {dialog&&<Modal close={close} wide={dialog==='edit'}>
 <div className="fr-row"><strong>{{invite:'Add a friend',share:'Send to '+active?.name,edit:'Edit inbox copy',import:'Add to your workspace'}[dialog]}</strong><span className="fr-push"/>{dismiss}</div>
 {alert}
 {dialog==='invite'&&<>
 <p>Share your code privately. Friends see your display name and photo.</p>
 <label>Your code · {data.name}</label>
 <div className="fr-row"><input readOnly value={data.code} onFocus={e=>e.target.select()}/><button className="fr-btn" onClick={()=>void run(async()=>{await navigator.clipboard.writeText(data.code);say('Copied.')})}><Copy size={15}/> Copy</button></div>
 <label>Friend code<input value={code} onChange={e=>input(e.target.value.trim())} placeholder="Paste their code here"/></label>
 <button disabled={busy||!code} className="fr-btn fr-primary" onClick={()=>act({op:'invite',code},'Check Requests for your invitation.')}>Send request</button></>}
 {dialog==='share'&&<>
 <p>Send an independent copy with embedded photos and videos. Changes won’t sync. Separate file attachments are excluded. Folders include direct notes only, up to 50 notes and 25 MiB per send.</p>
 {spaces}
 <div className="fr-row">{['note','folder'].map(k=><button className="fr-btn" key={k} aria-pressed={k===kind} onClick={()=>{mode(k);pick('')}}>{k==='note'?'Note':'Folder'}</button>)}</div>
 <select aria-label="Item to send" value={source} onChange={e=>pick(e.target.value)}><option value="">Choose a {kind}</option>{choices.map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</select>
 <button className="fr-btn fr-primary" disabled={!source||busy} onClick={()=>void run(()=>send(true))}>Send {kind} to {active?.name}</button></>}
 {dialog==='edit'&&item&&draft&&<>
 <input aria-label="Note title" value={draft.title} disabled={busy} maxLength={500} onChange={e=>{dirty.current=true;edit({...draft,title:e.target.value})}}/>
 <div className="fr-row"><small>Add to a workspace before uploading new files.</small>
 <button className="fr-btn fr-primary fr-push" disabled={busy||!draft.title.trim()} onClick={()=>act({op:'edit',id:item.id,...draft},'Inbox copy saved.')}>Save changes</button></div>
 <div className="fr-scroll" inert={busy}><RichTextEditor key={item.id} content={draft.content} mediaBase={'/api/friends/'+item.id} onChange={content=>{dirty.current=true;edit(d=>d&&({...d,content}))}}/></div></>}
 {dialog==='import'&&item&&<>
 <p>{item.title} · {item.byline}</p><label>Workspace{spaces}</label>
 <label>Folder<select value={folder} onChange={e=>place(e.target.value)}><option value="">No folder</option>{data.folders.filter(f=>f.workspace===space).map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
 <button className="fr-btn fr-primary" disabled={busy} onClick={()=>void run(async()=>{
  const n=await post<Added>({op:'import',id:item.id,rev:item.rev,workspace:space,folder:folder||null})
  if(space===workspace)added(n)
  show('');say('Added to '+data.spaces.find(s=>s.id===space)?.name+' · '+n.group)
  await reload()
 })}>Add to your workspace</button></>}
 </Modal>}
 </section>
}
