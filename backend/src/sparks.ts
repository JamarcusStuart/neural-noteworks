// All money and production values are integer tenths. Only the server owns time.
const minimums=[0,1,5,15,25,30,35,45,50,55,65,70,75,80,85,90,100]
export const tiers = [
  {name:'Basic', cost:0, gain:0, color:'#80d6c5', effect:'plain'},
  {name:'Ink', cost:300, gain:4, color:'#a7b9ec', effect:'ink'},
  {name:'Golden', cost:2700, gain:45, color:'#f1c466', effect:'gold'},
  {name:'Fire', cost:48000, gain:450, color:'#ff916e', effect:'fire'},
  {name:'Prism', cost:720000, gain:4500, color:'#c6a2ff', effect:'crystal'},
  {name:'Nova', cost:13500000, gain:45000, color:'#84dfff', effect:'nova'},
  {name:'Cosmic', cost:220000000, gain:450000, color:'#f59bcb', effect:'galaxy'},
  {name:'Celestial', cost:3500000000, gain:1800000, color:'#c8d8ff', effect:'planet'},
  {name:'Nebula', cost:20000000000, gain:6000000, color:'#a992fb', effect:'nebula'},
  {name:'Pulsar', cost:90000000000, gain:20000000, color:'#68e8ff', effect:'pulsar'},
  {name:'Quasar', cost:420000000000, gain:60000000, color:'#ffe3a3', effect:'quasar'},
  {name:'Supernova', cost:1800000000000, gain:200000000, color:'#ffac80', effect:'supernova'},
  {name:'Singularity', cost:8000000000000, gain:700000000, color:'#e5baff', effect:'blackhole'},
  {name:'Chronos', cost:32000000000000, gain:2000000000, color:'#f3da9a', effect:'clock'},
  {name:'Infinity', cost:140000000000000, gain:6000000000, color:'#91ffe2', effect:'infinity'},
  {name:'Multiverse', cost:500000000000000, gain:20000000000, color:'#d5baff', effect:'multiverse'},
  {name:'Eternity', cost:2000000000000000, gain:60000000000, color:'#fff3d2', effect:'eternity'},
 ].map((tier,i)=>({...tier,minimum:minimums[i]!}))

type Stats={chars:number;photos:number;revision?:string}
type Entry = { level:number; rate:number; ready:number; boost?:number; stats?:Stats }
export function measure(doc:unknown):Stats {
  const parts:string[]=[]
  let photos=0
  const walk=(node:unknown,depth:number)=>{
    if(!node || typeof node!=='object' || depth>55)return
    const n=node as {type?:string;text?:unknown;attrs?:{kind?:string;rows?:unknown};content?:unknown[]}
    if(n.type==='text' && typeof n.text==='string')parts.push(n.text)
    if(n.type==='image'||(n.type==='noteMedia'&&n.attrs?.kind==='image'))photos++
    if(n.type==='deskGrid'&&Array.isArray(n.attrs?.rows)){
      for(const row of n.attrs.rows)if(Array.isArray(row))for(const cell of row)if(typeof cell==='string')parts.push(cell.trim())
    }
    if(Array.isArray(n.content))for(const child of n.content)walk(child,depth+1)
  }
  walk(doc,0)
  const text=parts.join('').replace(/[\u200B\uFEFF]/gu,'').replace(/\s+/gu,' ').trim()
  return {chars:Array.from(text).length,photos}
}
export type Wallet = { at?:number; bank?:number; upgrades?:Record<string,Entry> }
const MAX=Number.MAX_SAFE_INTEGER
const add=(a:number,b:number)=>b>=MAX-a?MAX:a+b
const produce=(duration:number,rate:number)=>duration>Math.floor(MAX/rate)?MAX:duration*rate
export type OwnedNote={id:string;born:number;hub:string;stats?:Stats;edited?:number}
export type Action = {kind:'sync'} | {kind:'open';id:string} | {kind:'buy';id:string;level:number}
export function bonus(rate:number){
  return rate>=5000 ? 50 : rate>=500 ? 10 : rate>=50 ? 5 : 1
}
export function settle(old:Wallet, notes:Omit<OwnedNote,'hub'>[], now:number, action:Action){
  const at=Math.max(old.at??now,now)
  const start=Math.max(old.at??at,at-8*3600)
  const upgrades:Record<string,Entry>={}
  let bank=old.bank??0, total=0, message='', awarded=0, earned=0
  if(action.kind!=='sync' && !notes.some(n=>n.id===action.id))message='Note unavailable. Refresh the game.'
  const rows=notes.map(({id,born,stats={chars:0,photos:0},edited})=>{
    const prev=old.upgrades?.[id]
    const base=Math.floor(stats.chars/50)+10*stats.photos
    // Legacy rates include the old unconditional tenth. Preserve paid and study gains.
    const boost=prev?.boost??Math.max(0,(prev?.rate??1)-1)
    const entry={level:prev?.level??0,ready:prev?.ready??0,boost,stats,rate:base?add(base,boost):0}
    const since=Math.max(start,born)
    const split=Math.max(since,Math.min(at,edited??since))
    const before=prev?.stats ? prev.rate : edited===undefined ? entry.rate : 0
    earned=add(earned,add(produce(split-since,before),produce(Math.max(0,at-split),entry.rate)))
    return {id,entry,base}
  })
  bank=add(bank,earned)
  const items=rows.map(({id,entry,base})=>{
    if(base && action.kind==='open' && action.id===id && entry.ready<=at){
      awarded=bonus(entry.rate)
      entry.boost=add(entry.boost,awarded)
      entry.rate=add(base,entry.boost)
      entry.ready=at+300
    }
    if(action.kind==='buy' && action.id===id){
      const tier=tiers[entry.level+1]
      if(!tier || action.level!==entry.level+1)message='Upgrade changed. Check your current tier.'
      else if(notes.length<tier.minimum)message=tier.name+' requires '+tier.minimum+' notes.'
      else if(!base)message='Add 50 characters or a photo to activate this note.'
      else if(bank<tier.cost)message='Keep earning sparks for this upgrade.'
      else {
        bank-=tier.cost
        entry.level++
        entry.boost=add(entry.boost,tier.gain)
        entry.rate=add(base,entry.boost)
        message=tier.name+' note unlocked!'
      }
    }
    upgrades[id]=entry
    total=add(total,entry.rate)
    return {id,level:entry.level,rate:entry.rate,ready:entry.ready,base,chars:entry.stats.chars,photos:entry.stats.photos,bonus:base?bonus(entry.rate):0}
  })
  return {state:{bank,at,upgrades},view:{at,bank,total,items,tiers,message,awarded,earned}}
}


// Legacy wallets are read only once, inside the new account-wallet transaction.
// Settle each at the same timestamp, then combine. Existing bonuses, tier and
// cooldown are copied unchanged, including any purchased under the old prices.
export function mergeLegacy(legacy:{hub:string;state:Wallet}[],notes:OwnedNote[],now:number):Wallet{
  const cutover=legacy.reduce((at,w)=>Math.max(at,w.state.at??at),now)
  const byHub=new Map<string,OwnedNote[]>()
  for(const note of notes){
    const group=byHub.get(note.hub)
    if(group)group.push(note)
    else byHub.set(note.hub,[note])
  }
  let bank=0
  const upgrades:NonNullable<Wallet['upgrades']>={}
  for(const {hub,state} of legacy){
    const settled=settle(state,byHub.get(hub)??[],cutover,{kind:'sync'}).state
    bank=add(bank,settled.bank)
    Object.assign(upgrades,settled.upgrades)
  }
  return {at:cutover,bank,upgrades}
}
