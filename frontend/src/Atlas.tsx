import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,Plus,Minus,Maximize,Link2,Unlink,Search,ArrowUpRight} from 'lucide-react'
import {atlasSpacing,hubRadius,network,type Space,type Dot,type Snapshot,type Ball,type Edge} from "./atlasLayout"
import ForceGraph2D,{type ForceGraphMethods} from "react-force-graph-2d"
import './Atlas.css'
import {useLayoutMemory} from './useLayoutMemory'
import {DragStability} from './dragStability'
type Props={prefs:import('./theme').Preferences,current:string,request:<T>(path:string,init?:RequestInit)=>Promise<T>,run:(fn:()=>Promise<void>)=>Promise<unknown>,back:()=>void,open:(s:Space,id?:string)=>void,create:(s:Space,title:string)=>Promise<Dot>}
const blank:Snapshot={spaces:[],notes:[],links:[],bridges:[]}
const short=(s:string,n:number)=>s.length>n?s.slice(0,n-1)+'…':s
export default function Atlas(p:Props){
 const [data,set]=useState(blank),[id,pick]=useState(p.current),[query,search]=useState(''),[title,type]=useState('')
 const [busy,wait]=useState(false),[error,fail]=useState(''),[reload,retry]=useState(0),[loading,load]=useState(true)
 const host=useRef<HTMLDivElement>(null)
 const graph=useRef<ForceGraphMethods<Ball,Edge>|undefined>(undefined)
 const last=useRef({id:'',time:0}),lock=useRef(false),fit=useRef(true)
 const dragStability=useRef(new DragStability())
 const [size,resize]=useState({width:0,height:0}),[mode,linkMode]=useState(false)
 const [graphData,draw]=useState(()=>network(blank))
 const memory=useLayoutMemory("atlas",graphData.nodes)
 const {request}=p
 useEffect(()=>{
  const ro=new ResizeObserver(([r])=>{if(r)resize({width:r.contentRect.width,height:r.contentRect.height})})
  if(host.current)ro.observe(host.current)
  return ()=>ro.disconnect()
 },[])
 useEffect(()=>{let live=true;load(true);fail('')
 request<Snapshot>('/api/atlas').then(d=>{if(live){fit.current=true;set(d);pick('h:'+p.current)}}).catch(e=>{if(live)fail(e.message)}).finally(()=>{if(live)load(false)})
 return ()=>{live=false}},[request,reload,p.current])
 useEffect(()=>draw(old=>network(data,old.nodes)),[data])
 useEffect(()=>()=>dragStability.current.reset(),[graphData])
 const gathering=useRef(false)
 const mounted=size.width>0&&size.height>0
 useEffect(()=>{
  const fg=graph.current
  if(!mounted||!fg||!graphData.nodes.length)return
  const charge=fg.d3Force('charge') as {distanceMax?:(distance:number)=>unknown}|undefined
  charge?.distanceMax?.(graphData.nodes.filter(n=>n.space).length>1?108:Infinity)
  fg.d3Force('atlasSpacing',atlasSpacing(graphData.nodes))
  fg.d3ReheatSimulation()
 },[graphData,mounted])
 function gather(){
  if(!graph.current||lock.current||gathering.current)return
  dragStability.current.reset()
  memory.begin()
  gathering.current=true
  fit.current=true
  graph.current.d3ReheatSimulation()
 }
 const spaces=useMemo(()=>new Map(data.spaces.map(s=>[s.id,s])),[data])
 const selected=graphData.index.get(id)
 const hub=selected&&spaces.get(selected.hub)
 const duration=(ms:number)=>p.prefs.motion==='Reduced'||window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:ms
 const term=query.toLowerCase().trim()
 const neighbors=new Set(data.bridges.flatMap(l=>l.a===id?[l.b]:l.b===id?[l.a]:[]))
 function choose(n:Ball,focus=false){
  if(lock.current)return
  const now=Date.now(),s=spaces.get(n.hub)
  if(!focus&&mode&&selected&&!selected.space){
   if(neighbors.has(n.id)){fail('Already connected.');return}
   if(n.space||n.hub===selected.hub){fail('Choose a note in another workspace.');return}
   connect(n.id,true);return
  }
  if(!focus&&last.current.id===n.id&&now-last.current.time<400&&s){last.current.time=0;p.open(s,n.space?undefined:n.id);return}
  last.current={id:n.id,time:focus?0:now}
  pick(n.id);type('');search('');linkMode(false);fail('')
  if(focus&&n.x!=null&&n.y!=null)graph.current?.centerAt(n.x,n.y,duration(350))
 }
 function write(fn:()=>Promise<void>){
  if(lock.current)return
  lock.current=true;wait(true);fail('')
  void p.run(fn).catch(e=>fail(e.message)).finally(()=>{lock.current=false;wait(false)})
 }
 function connect(b:string,connected:boolean){
  if(!selected||selected.space||!b)return
  const a=selected.id
  write(async()=>{
   await request('/api/atlas/note-links',{method:'PUT',body:JSON.stringify({a,b,connected})})
   set(d=>{const rest=d.bridges.filter(l=>!(l.a===a&&l.b===b||l.a===b&&l.b===a));return {...d,bridges:connected?[...rest,{a,b}]:rest}})
   linkMode(false);search('')
  })
 }
 const radius=(n:Ball,k:number)=>(p.prefs.size==="Large"?1.25:p.prefs.size==="Small"?.8:1)*(n.space?hubRadius(n.degree,k):Math.min(1.8+Math.sqrt(n.degree)*1.15,7,(6+Math.min(5,Math.sqrt(n.degree)*1.6))/k))
 const matches=(n:Ball)=>mode?!!selected&&!n.space&&n.hub!==selected.hub&&!neighbors.has(n.id):!term||n.name.toLowerCase().includes(term)
 function row(n:Ball){return <button key={n.id} disabled={busy} onClick={()=>mode?connect(n.id,true):choose(n,true)}><i style={{background:n.color}}/>{n.name}{n.space&&<small>{n.degree} {n.degree===1?'note':'notes'}</small>}{!n.space&&<small>{spaces.get(n.hub)?.name}</small>}</button>}
 return <section className="atlas">
 <header style={{flexWrap:"wrap"}}><button title="Back to workspace" onClick={p.back}><ArrowLeft size={17}/></button><strong>Global knowledge graph</strong><small>{data.spaces.length} workspaces · {data.notes.length} notes</small>
 <button title="Zoom out" onClick={()=>graph.current?.zoom((graph.current?.zoom()??1)*.8,duration(250))}><Minus size={16}/></button>
 <button title="Zoom in" onClick={()=>graph.current?.zoom((graph.current?.zoom()??1)*1.25,duration(250))}><Plus size={16}/></button>
 {data.spaces.length>1&&<button type="button" disabled={busy} title="Bring workspaces closer and save layout" onClick={gather}>Gather</button>}
 <button title="Fit all" onClick={()=>graph.current?.zoomToFit(duration(350),50)}><Maximize size={15}/></button></header>
 <div className="atlas-body"><div ref={host} className="atlas-map">
 {memory.error&&<span className="layout-warning">{memory.error}</span>}
 {size.width>0&&size.height>0&&graphData.nodes.length>0&&<ForceGraph2D<Ball,Edge> ref={graph} graphData={graphData} {...size}
 backgroundColor="rgba(0,0,0,0)" nodeLabel={()=>''} nodeRelSize={2.2}
 nodeVal={n=>n.space?(hubRadius(n.degree,1)/2.2)**2:2+Math.sqrt(n.degree)*2.2}
 nodePointerAreaPaint={(n,color,c,k)=>{c.fillStyle=color;c.beginPath();c.arc(n.x??0,n.y??0,radius(n,k)+3/k,0,2*Math.PI);c.fill()}}
 nodeCanvasObject={(n,c,k)=>{
  if(n.x==null||n.y==null)return
  const r=radius(n,k),active=n.id===id,light=document.documentElement.dataset.theme==='light'
  c.save();c.globalAlpha=active||matches(n)?1:.23
  c.beginPath();c.arc(n.x,n.y,r,0,2*Math.PI);c.fillStyle=n.color;c.fill()
  if(n.space){
   // Cut a narrow circular groove into the fill. Keep the selection ring outside.
   const px=r*k
   c.save()
   c.beginPath();c.arc(n.x,n.y,r*(px < 5 ? .42 : .67),0,Math.PI*2)
   c.strokeStyle='#17212a';c.lineWidth=Math.min(r*.36,Math.max(.85,Math.min(1.8,px*.14))/k)
   c.stroke()
   c.restore()
  }
  if(active){c.beginPath();c.arc(n.x,n.y,r+3/k,0,2*Math.PI);c.lineWidth=1.2/k;c.strokeStyle=light?'#4b515b':'#e1dfd9';c.stroke()}
  if(active||n.space||p.prefs.labels==='Always'||(p.prefs.labels==='Auto'&&k>.55)){
   c.font=(active||n.space?'600 ':'400 ')+((parseInt(p.prefs.labelSize,10)+(n.space?2:0))/k)+'px system-ui, sans-serif'
   c.textAlign='center';c.textBaseline='top';c.fillStyle=light?'#303640':active?'#faf8f4':'#d3d1ce'
   c.fillText(short(n.name,34),n.x,n.y+r+(active?7:4)/k)
  }
  c.restore()
 }}
 linkColor={l=>l.cross?'rgba(68,190,175,.85)':document.documentElement.dataset.theme==='light'?'rgba(60,67,76,.36)':'rgba(203,201,196,.34)'}
 linkWidth={l=>l.cross?1.55:.8} linkDirectionalParticles={p.prefs.particles==='On' && p.prefs.motion!=='Reduced' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0} linkDirectionalParticleWidth={1}
 linkDirectionalParticleSpeed={.002} linkDirectionalParticleColor={()=>document.documentElement.dataset.theme==='light'?'#28323877':'#e1e0dc70'}
 onNodeClick={n=>choose(n)}
 onEngineTick={memory.restore}
 onNodeDrag={n=>{
  gathering.current=false
  memory.begin()
  if(dragStability.current.begin(n,graphData)){
   fit.current=false
   graph.current?.d3Force('dragStability',dragStability.current.force)
  }
 }}
 onNodeDragEnd={n=>{dragStability.current.end(n);memory.end()}}
 onEngineStop={()=>{
  dragStability.current.settle()
  if(gathering.current){gathering.current=false;memory.end()}
  else memory.settle()
  if(fit.current){fit.current=false;graph.current?.zoomToFit(duration(450),54)}}}
 cooldownTicks={190} d3AlphaDecay={.048} d3VelocityDecay={.45} enableNodeDrag enableZoomInteraction enablePanInteraction/>}
 </div><aside>
 {loading&&<p>Loading graph…</p>}
 {error&&<p role="alert">{error} <button disabled={busy} onClick={()=>{linkMode(false);retry(reload+1)}}>Reload</button></p>}
 <label><Search size={15}/><input type="search" placeholder={mode?'Find a note to connect':'Find workspace or note'} value={query} onChange={e=>search(e.target.value)}/></label>
 {mode&&<button onClick={()=>{linkMode(false);search('');fail('')}}>Cancel connection</button>}
 {term||mode?<div>{mode&&<p>Connecting {selected?.name} · Select a note in another workspace.</p>}
 {graphData.nodes.filter(n=>matches(n)&&(!term||n.name.toLowerCase().includes(term)||spaces.get(n.hub)?.name.toLowerCase().includes(term))).map(row)}</div>
 :selected&&hub&&<>
 <small>{selected.space?'Workspace':hub.name}</small><strong>{selected.name}</strong>
 <button disabled={busy} onClick={()=>p.open(hub,selected.space?undefined:id)}>Open {selected.space?'workspace':'note'} <ArrowUpRight size={15}/></button>
 {selected.space?<><form onSubmit={e=>{e.preventDefault();if(!title.trim())return;write(async()=>{const n=await p.create(hub,title.trim());set(d=>({...d,notes:[n,...d.notes]}));type('');pick(n.id)})}}>
 <input required maxLength={500} disabled={busy} placeholder="New note title" aria-label="New note title" value={title} onChange={e=>type(e.target.value)}/><button disabled={busy||!title.trim()} title="Add note"><Plus size={16}/></button></form>
 <strong>Notes · {selected.degree}</strong>{graphData.nodes.filter(n=>!n.space&&n.hub===hub.id).map(row)}</>:<>
 <button disabled={busy} onClick={()=>{linkMode(true);last.current.time=0}}><Link2 size={15}/> Connect note</button>
 <strong>Cross-workspace links · {neighbors.size}</strong>
 {[...neighbors].map(v=>{const n=graphData.index.get(v);return n&&<div className="atlas-pair" key={v}>{row(n)}<button disabled={busy} title="Disconnect notes" onClick={()=>connect(v,false)}><Unlink size={15}/></button></div>})}
 </>}
 </>}
 </aside></div></section>
}
