import {useEffect,useRef,useState} from 'react'
type Dot={id?:string|number;x?:number;y?:number;vx?:number;vy?:number}
type Position={id:string;x:number;y:number}
type Snapshot={revision:string|null;points:Position[]}
export function useLayoutMemory(scope:string,nodes:Dot[]){
 const [error,warn]=useState('')
 const store=useRef({ready:false,changed:false,held:false,dirty:false,writing:false,dead:false,revision:null as string|null,home:new Map<string,Position>(),pending:null as Position[]|null})
 const current=useRef(nodes)
 current.current=nodes
 function restore(){
  const s=store.current
  if(s.changed||!s.ready)return
  for(const n of current.current){
   const point=s.home.get(String(n.id))
   if(point){n.x=point.x;n.y=point.y;n.vx=0;n.vy=0}
  }
 }
 async function send(){
  const s=store.current
  if(!s.ready||s.writing||!s.pending||s.dead)return
  s.writing=true
  try{
   while(s.pending&&!s.dead){
    const points:Position[]=s.pending
    s.pending=null
    const r=await fetch('/api/layout',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope,revision:s.revision,points})})
    if(!r.ok)throw Error(r.status===409?'Layout changed elsewhere. Reload to sync.':'Layout not saved. Reload to retry.')
    s.revision=(await r.json()).revision
   }
  }catch(e){s.ready=false;if(!s.dead)warn(e instanceof Error?e.message:'Layout not saved.')}
  finally{s.writing=false}
 }
 useEffect(()=>{
  if(!scope)return
  const s={...store.current,ready:false,changed:false,held:false,dirty:false,writing:false,dead:false,revision:null,home:new Map<string,Position>(),pending:null}
  store.current=s
  warn('')
  const c=new AbortController()
  void fetch('/api/layout?scope='+encodeURIComponent(scope),{cache:'no-store',signal:c.signal}).then(async r=>{
   if(!r.ok)throw Error()
   const data:Snapshot=await r.json()
   if(c.signal.aborted)return
   store.current.revision=data.revision
   for(const p of data.points)s.home.set(p.id,p)
   s.ready=true
   restore()
   void send()
  }).catch(()=>{if(!c.signal.aborted)warn('Could not sync layout. Reload to retry.')})
  return ()=>{s.dead=true;c.abort()}
 },[scope])
 function save(){
  const s=store.current
  if(!s.dirty||s.held||!scope)return
  const points:Position[]=[]
  for(const n of current.current)if(n.id!=null&&typeof n.x==='number'&&typeof n.y==='number'&&Number.isFinite(n.x)&&Number.isFinite(n.y))points.push({id:String(n.id),x:n.x,y:n.y})
  if(!points.length)return
  if(points.length>5000){warn('Layout exceeds 5,000 nodes.');return}
  s.pending=points
  void send()
 }
 return {error,restore,begin(){const s=store.current;s.changed=true;s.held=true;s.dirty=true},
  end(){store.current.held=false;save()},
  settle(){restore();save();if(!store.current.held)store.current.dirty=false}}
}
