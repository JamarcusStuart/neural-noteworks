// Prices and wallet bank use tenths for backward compatibility. Rates are
// thousandths per second. The remaining 0..99 thousandths persist as carry.
export const tiers = [
  {name:'Prehistoric', cost:0, gain:0, color:'#d7a578', effect:'stone', minimum:0},
  {name:'Stone', cost:9, gain:1, color:'#acb7c1', effect:'stone', minimum:1},
  {name:'Clay', cost:24, gain:1, color:'#db8d69', effect:'tablet', minimum:1},
  {name:'Papyrus', cost:48, gain:1, color:'#e0cd8e', effect:'scroll', minimum:1},
  {name:'Ink', cost:90, gain:1, color:'#a7b9ec', effect:'ink', minimum:1},
  {name:'Parchment', cost:189, gain:15, color:'#dfb686', effect:'scroll', minimum:3},
  {name:'Golden', cost:400, gain:30, color:'#f1c466', effect:'gold', minimum:5},
  {name:'Ember', cost:979, gain:150, color:'#f07a42', effect:'flare', minimum:10},
  {name:'Fire', cost:2400, gain:300, color:'#ff916e', effect:'fire', minimum:15},
  {name:'Obsidian', cost:9295, gain:1500, color:'#958cae', effect:'stone', minimum:20},
  {name:'Prism', cost:36000, gain:3000, color:'#c6a2ff', effect:'crystal', minimum:25},
  {name:'Aurora', cost:155884, gain:15000, color:'#5ddbb5', effect:'wave', minimum:27},
  {name:'Nova', cost:675000, gain:30000, color:'#84dfff', effect:'nova', minimum:30},
  {name:'Stardust', cost:2724885, gain:150000, color:'#ffbda3', effect:'cluster', minimum:32},
  {name:'Cosmic', cost:11000000, gain:300000, color:'#f59bcb', effect:'galaxy', minimum:35},
  {name:'Lunar', cost:43874821, gain:600000, color:'#a5c0ea', effect:'moon', minimum:40},
  {name:'Celestial', cost:175000000, gain:1200000, color:'#c8d8ff', effect:'planet', minimum:45},
  {name:'Eclipse', cost:418330013, gain:2000000, color:'#d490f4', effect:'eclipse', minimum:47},
  {name:'Nebula', cost:1000000000, gain:4000000, color:'#a992fb', effect:'nebula', minimum:50},
  {name:'Magnetar', cost:2121320343, gain:6666666, color:'#72bafa', effect:'wave', minimum:52},
  {name:'Pulsar', cost:4500000000, gain:13333334, color:'#68e8ff', effect:'pulsar', minimum:55},
  {name:'Solar', cost:9721111047, gain:20000000, color:'#f2bf58', effect:'flare', minimum:60},
  {name:'Quasar', cost:21000000000, gain:40000000, color:'#ffe3a3', effect:'quasar', minimum:65},
  {name:'Hypernova', cost:43474130238, gain:66666666, color:'#f59990', effect:'cluster', minimum:67},
  {name:'Supernova', cost:90000000000, gain:133333334, color:'#ffac80', effect:'supernova', minimum:70},
  {name:'Event Horizon', cost:189736659610, gain:233333333, color:'#a98ade', effect:'eclipse', minimum:72},
  {name:'Singularity', cost:400000000000, gain:466666667, color:'#e5baff', effect:'blackhole', minimum:75},
  {name:'Hourglass', cost:800000000000, gain:666666666, color:'#e0b471', effect:'glass', minimum:77},
  {name:'Chronos', cost:1600000000000, gain:1333333334, color:'#f3da9a', effect:'clock', minimum:80},
  {name:'Paradox', cost:3346640106136, gain:2000000000, color:'#b9efd7', effect:'wave', minimum:82},
  {name:'Infinity', cost:7000000000000, gain:4000000000, color:'#91ffe2', effect:'infinity', minimum:85},
  {name:'Dimension', cost:13228756555322, gain:6666666666, color:'#dc95e5', effect:'cluster', minimum:87},
  {name:'Multiverse', cost:25000000000000, gain:13333333334, color:'#d5baff', effect:'multiverse', minimum:90},
  {name:'Genesis', cost:50000000000000, gain:20000000000, color:'#fff1bb', effect:'flare', minimum:95},
  {name:'Eternity', cost:100000000000000, gain:40000000000, color:'#fff3d2', effect:'eternity', minimum:100},
]
const previousLevels=[0,4,6,8,10,12,14,16,18,20,22,24,26,28,30,32,34]

                                                        
                                                                                     
export function measure(doc        )       {
  const parts         =[]
  let photos=0
  const walk=(node        ,depth       )=>{
    if(!node || typeof node!=='object' || depth>55)return
    const n=node                                                                                       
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
                                                                                                             
const MAX=Number.MAX_SAFE_INTEGER
const add=(a       ,b       )=>b>=MAX-a?MAX:a+b
const produce=(duration       ,rate       )=>BigInt(duration)*BigInt(rate)
                                                                                    
                                                                                                  
export function bonus(rate       ){
  return rate>=5000 ? 50 : rate>=500 ? 10 : rate>=50 ? 5 : 1
}
export function settle(old       , notes                        , now       , action       ){
  const at=Math.max(old.at??now,now)
  const start=Math.max(old.at??at,at-8*3600)
  const upgrades                     ={}
  let bank=old.bank??0, total=0, message='', awarded=0, accrued=0n
  if(action.kind!=='sync' && !notes.some(n=>n.id===action.id))message='Note unavailable. Refresh the game.'
  const rows=notes.map(({id,born,stats={chars:0,photos:0},edited})=>{
    const prev=old.upgrades?.[id]
    const base=Math.floor(stats.chars/50)+10*stats.photos
    // Legacy rates include the old unconditional tenth. Preserve paid and study gains.
    const boost=prev?.boost??Math.max(0,(prev?.rate??1)-1)
    const level=prev?.level??0
    const entry={level:old.era===1?level:(previousLevels[level]??0),ready:prev?.ready??0,boost,stats,rate:base?add(base,boost):0}
    const since=Math.max(start,born)
    const split=Math.max(since,Math.min(at,edited??since))
    const before=prev?.stats ? prev.rate : edited===undefined ? entry.rate : 0
    accrued+=produce(split-since,before)+produce(Math.max(0,at-split),entry.rate)
    return {id,entry,base}
  })
  const earned=Number(accrued)
  const fraction=(old.carry??0)+Number(accrued%100n)
  bank=add(bank,Number(accrued/100n)+Math.floor(fraction/100))
  const carry=bank===MAX?0:fraction%100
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
  return {state:{era:1,bank,carry,at,upgrades},view:{at,bank:bank+carry/100,total,items,tiers,message,awarded,earned}}
}


// Legacy wallets are read only once, inside the new account-wallet transaction.
// Settle each at the same timestamp, then combine. Existing bonuses, tier and
// cooldown are copied unchanged, including any purchased under the old prices.
export function mergeLegacy(legacy                            ,notes            ,now       )       {
  const cutover=legacy.reduce((at,w)=>Math.max(at,w.state.at??at),now)
  const byHub=new Map                    ()
  for(const note of notes){
    const group=byHub.get(note.hub)
    if(group)group.push(note)
    else byHub.set(note.hub,[note])
  }
  let bank=0,carry=0
  const upgrades                                ={}
  for(const {hub,state} of legacy){
    const settled=settle(state,byHub.get(hub)??[],cutover,{kind:'sync'}).state
    carry+=settled.carry
    bank=add(add(bank,settled.bank),Math.floor(carry/100))
    carry%=100
    Object.assign(upgrades,settled.upgrades)
  }
  return {era:1,at:cutover,bank,carry,upgrades}
}
