const assert=require('node:assert/strict')
const {settle,tiers,bonus,mergeLegacy}=require(process.cwd()+'/backend/src/sparks.ts')
const notes=[{id:'a',born:0,hub:'one'},{id:'b',born:0,hub:'two'},{id:'c',born:0,hub:'three'}]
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
assert.deepEqual(merged.upgrades,{a:{level:3,rate:527,ready:450},b:{level:1,rate:9,ready:360}})
assert.deepEqual(run(merged,200).state,merged)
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
assert.equal(settle(merged,[{id:'new',born:219}],220,sync).view.earned,1)
assert.deepEqual(settle(merged,[],220,sync).state.upgrades,{})
assert.equal(run(merged,200,{kind:'buy',level:4,id:'a'}).view.items[0].level,3)
assert.equal(run(merged,200,{kind:'buy',level:2,id:'foreign'}).state.bank,merged.bank)
assert.deepEqual([1,49,50,499,500,4999,5000].map(bonus),[1,1,5,5,10,10,50])
assert.equal(tiers.length,17)
assert.deepEqual(tiers.slice(0,7).map(t=>t.gain),[1,4,45,450,4500,45000,450000])
assert.deepEqual(tiers.slice(0,7).map(t=>t.name),['Basic','Ink','Golden','Fire','Prism','Nova','Cosmic'])
const formerCosts=[0,150,900,12000,180000,2700000,40000000]
for(let i=1;i<7;i++)assert(tiers[i].cost>formerCosts[i])
let w=run({at:0,bank:Number.MAX_SAFE_INTEGER},0)
for(let i=1;i<tiers.length;i++){
 const buy={kind:'buy',level:i,id:'a'}
 assert(Number.isSafeInteger(tiers[i].cost))
 assert(tiers[i].cost>tiers[i-1].cost)
 const prev=w.view.items[0].rate,before=w.state.bank
 w=run(w.state,0,buy)
 assert.equal(w.view.items[0].rate,prev+tiers[i].gain)
 assert.equal(w.state.bank,before-tiers[i].cost)
 assert.deepEqual(run(w.state,0,buy).state,w.state)
 assert.equal(w.view.items[1].rate,1)
}
assert(w.view.items[0].rate>10000000)
assert.equal(run({at:0,bank:Number.MAX_SAFE_INTEGER-2,upgrades:{a:{level:16,rate:Number.MAX_SAFE_INTEGER,ready:0}}},28800).state.bank,Number.MAX_SAFE_INTEGER)
console.log('PASS merge, legacy tiers/rates/cooldowns, new notes, shared wallet, all 17 tiers, replay, offline limit and safe-integer ceiling')
