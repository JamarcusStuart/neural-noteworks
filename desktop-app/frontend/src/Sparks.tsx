import {useEffect,useMemo,useRef,useState} from 'react'
import ForceGraph2D,{type ForceGraphMethods} from 'react-force-graph-2d'
import {ArrowLeft,ArrowUpRight,Sparkles,Maximize,Pause,Play,Search,Minus,Plus,Check} from 'lucide-react'
import {DragStability} from './dragStability'
import {sparkSprite} from './sparkArt'
import './Sparks.css'

type Space={id:string;name:string}
type Note={id:string;name:string;color:string;hub:string}
type Dot=Note&{x?:number;y?:number;fx?:number;fy?:number}
type Edge={source:string|{id:string};target:string|{id:string}}
type Row={chars:number;photos:number;base:number;id:string;level:number;rate:number;ready:number;bonus:number}
type Tier={minimum:number;name:string;cost:number;gain:number;color:string;effect:string}
type Topology={notes:Note[];spaces:Space[];links:{source:string;target:string}[]}
type Snapshot=Topology&{earned:number;bank:number;at:number;total:number;items:Row[];tiers:Tier[];message:string}
type Props={initial:string;reduced:boolean;open:(space:Space,id:string)=>void;back:()=>void;request:<T>(path:string,init?:RequestInit)=>Promise<T>}
const fmt=new Intl.NumberFormat(undefined,{maximumFractionDigits:3})
const compact=new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1})
const money=(tenths:number)=>fmt.format(tenths/10)
const priceTag=(tenths:number)=>tenths>=100000?compact.format(tenths/10):money(tenths)
const MAX=Number.MAX_SAFE_INTEGER
const blank:Topology={notes:[],spaces:[],links:[]}
function waitTime(s:number){
  return s<60?s+' sec':s<3600?Math.ceil(s/60)+' min':s<86400?(s/3600).toFixed(1)+' hr':(s/86400).toFixed(1)+' days'
}
function Art({tier}:{tier:Tier}){
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const c=ref.current?.getContext('2d')
    if(c){c.clearRect(0,0,112,112);c.drawImage(sparkSprite(tier.effect,tier.color,0,true),0,0)}
  },[tier.effect,tier.color])
  return <canvas ref={ref} width={112} height={112} aria-hidden="true"/>
}
export default function Sparks(p:Props){
  const [id,select]=useState(p.initial)
  const [snapshot,set]=useState<Snapshot>()
  const eras=!snapshot||snapshot.tiers[0]?.name==='Prehistoric'
  const divisor=eras?1000:10
  const sparks=(n:number)=>fmt.format(n/divisor)
  const short=(n:number)=>n>=100*divisor?compact.format(n/divisor):sparks(n)
  const [topology,setTopology]=useState(JSON.stringify(blank))
  const [elapsed,time]=useState(0)
  const [busy,wait]=useState(false)
  const [message,say]=useState('')
  const [error,fail]=useState('')
  const [query,search]=useState('')
  const [hub,setHub]=useState('')
  const [showOwned,toggleOwned]=useState(false)
  const [paused,pause]=useState(p.reduced||window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const stability=useRef(new DragStability())
  const host=useRef<HTMLDivElement>(null)
  const graph=useRef<ForceGraphMethods<Dot,Edge>|undefined>(undefined)
  const [size,resize]=useState({width:0,height:0})
  const initialSync=useRef(true)
  const clock=useRef(performance.now()),lock=useRef(false),fit=useRef(true)
  const topo=useMemo(()=>JSON.parse(topology) as Topology,[topology])
  const spaces=useMemo(()=>new Map(topo.spaces.map(s=>[s.id,s])),[topo])
  const rows=useMemo(()=>new Map(snapshot?.items.map(r=>[r.id,r])),[snapshot])
  const current=topo.notes.find(n=>n.id===id)??topo.notes[0]
  const chosen=current&&rows.get(current.id)
  const bank=Math.min(MAX,(snapshot?.bank??0)+(snapshot?.total??0)*elapsed/(divisor/10))
  const remaining=Math.max(0,(chosen?.ready??0)-(snapshot?.at??0)-elapsed)
  // The topology string is unchanged by income polling. Retain the canvas and
  // graph coordinates while the balance and tier artwork update.
  const positions=useRef(new Map<string,Dot>())
  const data=useMemo(()=>{
    const ids=new Set(topo.notes.map(n=>n.id))
    const groupCounts=new Map<string,number>()
    const spacing=Math.max(150,Math.sqrt(topo.notes.length)*55)
    const groups=new Map(topo.spaces.map((s,i)=>[s.id,i]))
    const nodes:Dot[]=topo.notes.map(n=>{
      const i=groupCounts.get(n.hub)??0
      groupCounts.set(n.hub,i+1)
      const g=groups.get(n.hub)??0,z=topo.spaces.length>1?spacing*Math.sqrt(g):0
      const r=55*Math.sqrt(i),a=2.39996*i
      const old=positions.current.get(n.id)
      return {...n,x:old?.x??z*Math.cos(g*2.39996)+r*Math.cos(a),y:old?.y??z*Math.sin(g*2.39996)+r*Math.sin(a)}
    })
    const links=topo.links.filter(l=>ids.has(l.source)&&ids.has(l.target)).map(l=>({...l}))
    positions.current=new Map(nodes.map(n=>[n.id,n]))
    return {nodes,links}
  },[topo])
  async function sync(buy?:{id:string;level:number}){
    if(lock.current)return
    lock.current=true
    wait(true)
    try{
      const result=await p.request<Snapshot>('/api/sparks',{
        method:'POST',body:JSON.stringify(buy?{kind:'buy',...(eras?{era:1}:{}),...buy}:{kind:'sync'}),signal:AbortSignal.timeout(15000)
      })
      clock.current=performance.now()
      time(0);set(result)
      setTopology(JSON.stringify({notes:result.notes,spaces:result.spaces,links:result.links}))
      fail('')
      if(initialSync.current&&result.earned>0)say('+'+fmt.format(result.earned/(result.tiers[0]?.name==='Prehistoric'?1000:10))+' sparks since your last visit')
      initialSync.current=false
      if(buy)say(result.message)
    }catch{fail('Sync interrupted. Reconnect to verify your balance.')}
    finally{lock.current=false;wait(false)}
  }
  useEffect(()=>{
    const ro=new ResizeObserver(([entry])=>{if(entry)resize({width:Math.floor(entry.contentRect.width),height:Math.floor(entry.contentRect.height)})})
    if(host.current)ro.observe(host.current)
    void sync()
    const timer=setInterval(()=>time(Math.min(28800,Math.floor((performance.now()-clock.current)/1000))),250)
    const refresh=()=>{if(!document.hidden)void sync()}
    const poll=setInterval(refresh,30000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{ro.disconnect();clearInterval(timer);clearInterval(poll);document.removeEventListener('visibilitychange',refresh)}
  },[])
  useEffect(()=>{
    const fg=graph.current
    if(!fg)return
    const link=fg.d3Force('link') as unknown as {distance:(d:number)=>void}|undefined
    const charge=fg.d3Force('charge') as unknown as {strength:(d:number)=>void}|undefined
    link?.distance(105)
    charge?.strength(-550)
    fg.d3ReheatSimulation()
    fit.current=true
    return ()=>stability.current.reset()
  },[size,data])
  const needle=query.trim().toLowerCase()
  const matches=(n:Note)=>(!hub||hub===n.hub)&&(!needle||n.name.toLowerCase().includes(needle)||(spaces.get(n.hub)?.name.toLowerCase()??'').includes(needle))
  const options=topo.notes.filter(matches)
  function pick(value:string,focus=false){
    select(value);say('')
    const n=data.nodes.find(n=>n.id===value)
    if(focus&&n)graph.current?.centerAt(n.x,n.y,paused?0:240)
  }
  const nextTier=chosen&&snapshot?.tiers[chosen.level+1]
  const count=snapshot?.notes.length??0
  const seconds=nextTier&&snapshot?.total?Math.ceil(Math.max(0,nextTier.cost-bank)*(divisor/10)/snapshot.total):0
  const light=document.documentElement.dataset.theme==='light'
  const rFor=(level:number)=>level===0?8:Math.min(17,9+level*.24)
  return <section className="sparks sp-galaxy">
    <header>
      <button aria-label="Return to knowledge graph" onClick={p.back}><ArrowLeft size={17}/></button>
      <div className="sp-heading"><strong>Study Sparks</strong><small>All workspaces · {topo.notes.length} notes</small></div>
      <span className="sp-balance" title={money(bank)+' sparks'}><Sparkles size={17}/>{snapshot?money(bank):'…'} sparks</span>
      <span className="sp-speed">+{short(snapshot?.total??0)}/sec</span>
    </header>
    <div className="sp-body">
      <div className="sp-map" ref={host}>
        {size.width>0&&size.height>0&&data.nodes.length>0&&<ForceGraph2D<Dot,Edge>
          ref={graph} graphData={data} {...size} backgroundColor="rgba(0,0,0,0)"
          nodeLabel={()=>''} linkColor={()=>light?'#4653604d':'#c5c7d13d'}
          autoPauseRedraw={paused} cooldownTicks={85} warmupTicks={35}
          onNodeClick={n=>{select(n.id);say('');setHub('');search('')}}
          onNodeDrag={n=>{
            if(stability.current.begin(n,data)){
              fit.current=false
              graph.current?.d3Force('dragStability',stability.current.force)
            }
          }} onNodeDragEnd={n=>stability.current.end(n)}
          onEngineStop={()=>{stability.current.settle();if(fit.current){fit.current=false;graph.current?.zoomToFit(paused?0:300,Math.min(72,size.width/5,size.height/5))}}}
          nodePointerAreaPaint={(n,col,c,k)=>{
            c.fillStyle=col;c.beginPath();c.arc(n.x??0,n.y??0,(rFor(rows.get(n.id)?.level??0)*1.55+3)/k,0,Math.PI*2);c.fill()
          }}
          nodeCanvasObject={(n,c,k)=>{
            if(n.x==null||n.y==null)return
            const row=rows.get(n.id),level=row?.level??0,active=n.id===current?.id
            const tier=snapshot?.tiers[level]
            const color=tier?tier.color:n.color
            const r=rFor(level),t=performance.now()
            c.save();c.translate(n.x,n.y);c.scale(1/k,1/k)
            if(!matches(n)&&!active)c.globalAlpha=.24
            if(tier){
              const w=r*112/31
              c.drawImage(sparkSprite(tier.effect,color,t,paused),-w/2,-w/2,w,w)
            }else{
              c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.fillStyle=color;c.fill()
              c.strokeStyle=light?'#23314780':'#ffffff55';c.stroke()
            }
            if(active){
              c.beginPath();c.arc(0,0,r*(1.7),0,Math.PI*2)
              c.strokeStyle=light?'#222932':'#f2f1ec';c.lineWidth=1.3;c.stroke()
            }
            const bottom=r*1.65
            c.textAlign='center';c.font='500 12px system-ui'
            const label=n.name.length>22?n.name.slice(0,21)+'…':n.name
            if(active||k>.65){c.fillStyle=light?'#253040':'#e5e4e4';c.fillText(label,0,bottom+15)}
            if(row){
              c.fillStyle=light?'#174a4c':color;c.font='600 11px system-ui'
              c.fillText(short(row.rate)+'/s',0,bottom+(active||k>.65?29:13))
              if(row.rate>0&&!paused&&(active||matches(n))){
                const phase=(t%1000)/1000
                c.globalAlpha*=Math.min(1,phase*9,(1-phase)*3)
                c.fillText('+'+short(row.rate),0,-bottom-7-23*phase)
              }
            }
            c.restore()
          }}
        />}
        {!snapshot&&!error&&<p>Loading your notes…</p>}
        {snapshot&&!current&&<p>Create a note in any workspace to start earning.</p>}
        <div className="sp-tools">
          <button title="Fit notes" aria-label="Fit notes" onClick={()=>graph.current?.zoomToFit(paused?0:250,48)}><Maximize size={15}/></button>
          <button title="Zoom out" aria-label="Zoom out" onClick={()=>graph.current?.zoom((graph.current?.zoom()??1)*.8,paused?0:200)}><Minus size={15}/></button>
          <button title="Zoom in" aria-label="Zoom in" onClick={()=>graph.current?.zoom((graph.current?.zoom()??1)*1.25,paused?0:200)}><Plus size={15}/></button>
          <button aria-pressed={!paused} onClick={()=>pause(!paused)}>{paused?<Play size={14}/>:<Pause size={14}/>} Effects</button>
        </div>
        {current&&chosen&&<div className="sp-node-info"><Art tier={snapshot!.tiers[chosen.level]}/><div><strong>{current.name}</strong><small>{spaces.get(current.hub)?.name} · {sparks(chosen.rate)} sparks/sec</small></div></div>}
      </div>
      <aside>
        <div className="sp-head">
          <h2>Note upgrades</h2>
          <div className="sp-filter">
            <label><Search size={15}/><input type="search" placeholder="Find a note…" aria-label="Find a note" value={query} onChange={e=>search(e.target.value)}/></label>
            <select aria-label="Filter by workspace" value={hub} onChange={e=>setHub(e.target.value)}>
              <option value="">All workspaces</option>
              {topo.spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          {current&&<select aria-label="Choose a note to upgrade" value={options.some(n=>n.id===current.id)?current.id:''} onChange={e=>pick(e.target.value,true)}>
            {!options.some(n=>n.id===current.id)&&<option value="" disabled>{options.length?'Select matching note':'No matching notes'}</option>}
            {topo.spaces.map(s=>{
              const group=options.filter(n=>n.hub===s.id)
              return group.length?<optgroup key={s.id} label={s.name}>{group.map(n=><option key={n.id} value={n.id}>{n.name} · {short(rows.get(n.id)?.rate??0)}/s</option>)}</optgroup>:null
            })}
          </select>}
          {chosen&&snapshot&&current&&<div className="sp-study">
            <span>{snapshot.tiers[chosen.level].name} · {sparks(chosen.rate)}/s</span>
            <button disabled={busy||!!error} onClick={()=>{const space=spaces.get(current.hub);if(space)p.open(space,chosen.id)}}>Study <ArrowUpRight size={14}/></button>
            <small>{chosen.chars.toLocaleString()} characters · {chosen.photos} {chosen.photos===1?'photo':'photos'} · {sparks(chosen.base)}/s base</small>
            {chosen.base===0?<small>Add {50-chosen.chars} more characters or a photo to earn Sparks.</small>:<small>+{sparks(chosen.bonus)}/s {remaining?'in '+Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0'):'on next open'}</small>}
          </div>}
          {error?<button role="alert" onClick={()=>void sync()}>{error} Retry</button>:<div role="status">{message}</div>}
        </div>
        {chosen&&snapshot&&<div className="sp-time">
          <span>{chosen.level}/{snapshot.tiers.length-1} upgrades</span>
          <span>{!nextTier?'All tiers unlocked':count<nextTier.minimum?count+'/'+nextTier.minimum+' notes for '+nextTier.name:!chosen.base?'Earnings paused':seconds===0?'Upgrade ready':waitTime(seconds)+' to '+nextTier.name}</span>
        </div>}
        {snapshot&&chosen&&chosen.level>0&&<button className="sp-owned-toggle" onClick={()=>toggleOwned(!showOwned)}>{showOwned?'Hide':'Show'} owned upgrades ({chosen.level})</button>}
        {snapshot&&chosen&&snapshot.tiers.slice(1).map((tier,i)=>{
          const level=i+1,next=level===chosen.level+1,owned=level<=chosen.level
          if(owned&&!showOwned)return null
          const locked=!owned&&count<tier.minimum
          const price=priceTag(tier.cost)
          return <button key={tier.name} className={'sp-tier'+(next?' next':'')+(locked?' sp-locked':'')} disabled={busy||!!error||!next||locked||!chosen.base||bank<tier.cost}
            title={tier.minimum+' notes · '+money(tier.cost)+' sparks · +'+sparks(tier.gain)+' per second'} onClick={()=>void sync({id:chosen.id,level})}>
            <span className="sp-symbol" style={{background:tier.color+'12'}}><Art tier={tier}/></span>
            <span>{tier.name} note<small>+{short(tier.gain)} sparks/sec</small></span>
            <span>{owned?<Check size={15}/>:<>
              {next&&!locked&&chosen.base>0&&bank>=tier.cost?'Buy · '+price:price}
              <small>{locked?count+'/':''}{tier.minimum} {tier.minimum===1?'note':'notes'}</small>
            </>}</span>
            {next&&locked?<progress aria-label="Notes toward upgrade" max={tier.minimum} value={count}/>:next&&<progress aria-label="Savings toward upgrade" max={tier.cost} value={Math.min(bank,tier.cost)}/>}
          </button>
        })}
        <details><summary>How sparks work</summary>
          {eras?'Prehistoric notes earn 0.001 Sparks/s per 50 characters and 0.010 per photo.':'Basic notes earn 0.1 Sparks/s per 50 characters and 1 per photo.'} Extra spaces, titles and videos do not count. All saved notes across your workspaces unlock tiers. Upgrades and study boosts pause below 50 characters without a photo. Open an earning note every five minutes for a permanent boost. {eras?'At 0.05, 0.5 and 5/s the bonus increases.':'Bonuses increase as note earnings grow.'} Buy tiers in order from your shared account balance. Earn up to eight hours while away. Deleted notes stop earning.
        </details>
      </aside>
    </div>
  </section>
}
