const assert=require('node:assert/strict')
const {measure,settle,tiers,bonus,mergeLegacy}=require(process.cwd()+'/backend/src/sparks.ts')
const notes=[{id:'a',born:0,hub:'one'},{id:'b',born:0,hub:'two'},{id:'c',born:0,hub:'three'}]
notes.forEach(n=>n.stats={chars:50,photos:0})
const sync={kind:'sync'},open={kind:'open',id:'a'}
const run=(s,t,a=sync)=>settle(s,notes,t,a)
const legacy=[
 {hub:'one',state:{at:100,bank:1200,upgrades:{a:{level:3,rate:527,ready:450},deleted:{level:6,rate:500001,ready:0}}}},
 {hub:'two',state:{at:150,bank:400,upgrades:{b:{level:1,rate:9,ready:360}}}},
]
const original=structuredClone(legacy)
const merged=mergeLegacy(legacy,notes,200)
assert.deepEqual(legacy,original)
assert.equal(merged.bank,1200+400+100*527+50*9)
assert.deepEqual(Object.fromEntries(Object.entries(merged.upgrades).map(([id,{level,rate,ready}])=>[id,{level,rate,ready}])),{a:{level:3,rate:527,ready:450},b:{level:1,rate:9,ready:360}})
assert.equal(run(merged,200).state.bank,merged.bank)
assert.equal(run(merged,200).view.total,537)
assert.equal(run(merged,449,open).view.awarded,0)
assert.equal(run(merged,450,open).view.awarded,10)
assert.equal(run(merged,360,{kind:'open',id:'b'}).view.awarded,1)
assert.equal(run(merged,201,{kind:'open',id:'c'}).view.awarded,1)
assert.equal(run(merged,300).view.earned,53700)
assert.equal(mergeLegacy([],notes,200).bank,0)
assert.equal(mergeLegacy(legacy,notes,201).bank,merged.bank+536)
assert.equal(mergeLegacy(legacy,notes,90).at,150)
assert.equal(run(merged,90000).view.earned,537*28800)
assert.equal(settle(merged,[{id:'new',born:219,stats:{chars:50,photos:0}}],220,sync).view.earned,1)
assert.deepEqual(settle(merged,[],220,sync).state.upgrades,{})
assert.equal(run(merged,200,{kind:'buy',level:4,id:'a'}).view.items[0].level,3)
assert.equal(run(merged,200,{kind:'buy',level:2,id:'foreign'}).state.bank,merged.bank)
assert.deepEqual([1,49,50,499,500,4999,5000].map(bonus),[1,1,5,5,10,10,50])
assert.equal(tiers.length,17)
assert.deepEqual(tiers.slice(0,7).map(t=>t.gain),[0,4,45,450,4500,45000,450000])
assert.deepEqual(tiers.slice(0,7).map(t=>t.name),['Basic','Ink','Golden','Fire','Prism','Nova','Cosmic'])
const formerCosts=[0,150,900,12000,180000,2700000,40000000]
for(let i=1;i<7;i++)assert(tiers[i].cost>formerCosts[i])
const min=[0,1,5,15,25,30,35,45,50,55,65,70,75,80,85,90,100]
assert.deepEqual(tiers.map(t=>t.minimum),min)
const note=(chars,photos=0,edited=0)=>({id:'a',born:0,stats:{chars,photos},edited})
const check=(chars,photos=0)=>settle({},[note(chars,photos)],0,sync).view.total
assert.deepEqual([check(0),check(49),check(50),check(99),check(100),check(0,1),check(150,2)],[0,0,1,1,2,10,23])
assert.deepEqual(measure({content:[{type:'text',text:'    '},{type:'paragraph',content:[{type:'text',text:'🌙'.repeat(49)},{type:'text',text:'x'}]},{type:'noteMedia',attrs:{kind:'image'}},{type:'image'},{type:'noteMedia',attrs:{kind:'video'}},{type:'deskGrid',attrs:{rows:[['hi']]}}]}),{chars:52,photos:2})
const paused=settle(merged,[note(0,0,210)],500,open)
assert.equal(paused.view.earned,5270)
assert.equal(paused.view.total,0)
assert.equal(paused.view.awarded,0)
assert.equal(settle(paused.state,[note(100,0,550)],560,sync).view.earned,5280)
assert.equal(settle({bank:1000},[note(0)],0,{kind:'buy',id:'a',level:1}).state.bank,1000)
while(notes.length<100)notes.push({id:'extra'+notes.length,born:0,stats:{chars:0,photos:0}})
let w=run({at:0,bank:Number.MAX_SAFE_INTEGER},0)
for(let i=1;i<tiers.length;i++){
 const buy={kind:'buy',level:i,id:'a'}
 assert(Number.isSafeInteger(tiers[i].cost))
 assert(tiers[i].cost>tiers[i-1].cost)
 const prev=w.view.items[0].rate,before=w.state.bank
 const locked=settle(w.state,notes.slice(0,min[i]-1),0,buy)
 assert.equal(locked.state.bank,before)
 assert(locked.view.message)
 w=settle(w.state,notes.slice(0,min[i]),0,buy)
 assert.equal(w.view.items[0].rate,prev+tiers[i].gain)
 assert.equal(w.state.bank,before-tiers[i].cost)
 assert.deepEqual(settle(w.state,notes.slice(0,min[i]),0,buy).state,w.state)
 if(i>1)assert.equal(w.view.items[1].rate,1)
}
assert(w.view.items[0].rate>10000000)
assert.equal(run({at:0,bank:Number.MAX_SAFE_INTEGER-2,upgrades:{a:{level:16,rate:Number.MAX_SAFE_INTEGER,ready:0}}},28800).state.bank,Number.MAX_SAFE_INTEGER)
console.log('PASS merge, legacy tiers/rates/cooldowns, new notes, shared wallet, all 17 tiers, replay, offline limit and safe-integer ceiling')
