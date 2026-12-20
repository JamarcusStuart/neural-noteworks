// All money and production values are integer tenths. Only the server owns time.
export const tiers = [
  {name:'Basic', cost:0, gain:1, color:'#80d6c5', effect:'plain'},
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
]
type Entry = { level:number; rate:number; ready:number }
export type Wallet = { at?:number; bank?:number; upgrades?:Record<string,Entry> }
const MAX=Number.MAX_SAFE_INTEGER
const add=(a:number,b:number)=>b>=MAX-a?MAX:a+b
const produce=(duration:number,rate:number)=>duration>Math.floor(MAX/rate)?MAX:duration*rate
export type OwnedNote={id:string;born:number;hub:string}
export type Action = {kind:'sync'} | {kind:'open';id:string} | {kind:'buy';id:string;level:number}
export function bonus(rate:number){
  return rate>=5000 ? 50 : rate>=500 ? 10 : rate>=50 ? 5 : 1
}
export function settle(old:Wallet, notes:{id:string;born:number}[], now:number, action:Action){
  const at=Math.max(old.at??now,now)
  const start=Math.max(old.at??at,at-8*3600)
  const upgrades:Record<string,Entry>={}
  let bank=old.bank??0, total=0, message='', awarded=0, earned=0
  if(action.kind!=='sync' && !notes.some(n=>n.id===action.id))message='Note unavailable. Refresh the game.'
  const rows=notes.map(({id,born})=>{
    const entry={...(old.upgrades?.[id]??{level:0,rate:1,ready:0})}
    earned=add(earned,produce(Math.max(0,at-Math.max(start,born)),entry.rate))
    return {id,entry}
  })
  bank=add(bank,earned)
  const items=rows.map(({id,entry})=>{
    if(action.kind==='open' && action.id===id && entry.ready<=at){
      awarded=bonus(entry.rate)
      entry.rate=add(entry.rate,awarded)
      entry.ready=at+300
    }
    if(action.kind==='buy' && action.id===id){
      const tier=tiers[entry.level+1]
      if(!tier || action.level!==entry.level+1)message='Upgrade changed. Check your current tier.'
      else if(bank<tier.cost)message='Keep earning sparks for this upgrade.'
      else {
        bank-=tier.cost
        entry.level++
        entry.rate=add(entry.rate,tier.gain)
        message=tier.name+' note unlocked!'
      }
    }
    if(entry.level || entry.ready)upgrades[id]=entry
    total=add(total,entry.rate)
    return {id,...entry,bonus:bonus(entry.rate)}
  })
  return {state:{bank,at,upgrades},view:{at,bank,total,items,tiers,message,awarded,earned}}
}


// Legacy wallets are read only once, inside the new account-wallet transaction.
// Settle each at the same timestamp, then combine. Existing rate, tier and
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
