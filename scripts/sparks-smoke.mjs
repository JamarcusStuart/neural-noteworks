import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Pool} from 'pg'
const origin='http://sparks.example.test'
const password=process.env.FIXTURE_PASSWORD
const ids={
 a:'10000000-0000-4000-8000-000000000001',
 b:'10000000-0000-4000-8000-000000000002',
 foreign:'10000000-0000-4000-8000-000000000003',
 wa:'20000000-0000-4000-8000-000000000001',
 wb:'20000000-0000-4000-8000-000000000002',
 wf:'20000000-0000-4000-8000-000000000003'
}
async function request(path,data,cookie='',expected=200,src=origin){
 const r=await fetch('http://127.0.0.1:3000'+path,{method:'POST',headers:{
   origin:src,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})
 },body:JSON.stringify(data)})
 const body=await r.json()
 assert.equal(r.status,expected,path+': '+JSON.stringify(body).slice(0,160))
 return {body,cookie:r.headers.get('set-cookie')?.split(';')[0]}
}
const sync={kind:'sync'}
const game=(cookie,body=sync,expected=200)=>request('/api/sparks',body,cookie,expected).then(r=>r.body)
await game('',sync,401)
const alice=(await request('/api/auth/login',{email:'alice@example.test',password})).cookie
const bob=(await request('/api/auth/login',{email:'bob@example.test',password})).cookie
assert(alice&&bob)
await request('/api/sparks',sync,alice,403,'http://invalid.example.test')
let a=await game(alice),b=await game(bob)
assert.deepEqual(a.notes.map(n=>n.id).sort(),[ids.a,ids.b])
assert.deepEqual(a.spaces.map(s=>s.id).sort(),[ids.wa,ids.wb])
assert.deepEqual(a.links,[{source:ids.a,target:ids.b}])
assert.deepEqual(b.notes.map(n=>n.id),[ids.foreign])
assert.equal(a.items.find(n=>n.id===ids.a).rate,50)
assert.equal(a.items.find(n=>n.id===ids.a).level,2)
assert.equal(a.items.find(n=>n.id===ids.b).rate,5)
assert.equal(a.total,55)
assert(a.bank>=300000&&a.bank<310000)
assert(b.bank>=99999&&b.bank<110000)
const repeat=await game(alice)
assert(repeat.bank<310000)
const locked=await game(alice,{kind:'open',id:ids.a})
assert.equal(locked.awarded,0)
const simultaneous=await Promise.all([game(alice,{kind:'open',id:ids.b}),game(alice,{kind:'open',id:ids.b})])
assert.equal(simultaneous.reduce((n,r)=>n+r.awarded,0),1)
a=await game(alice)
const funds=a.bank
const purchase={kind:'buy',id:ids.a,level:3}
assert.equal(b.total,0)
assert.equal((await game(bob,{kind:'open',id:ids.foreign})).awarded,0)
assert.equal((await game(alice,purchase)).message,'Fire requires 15 notes.')
for(let i=0;i<13;i++)await request('/api/workspaces/'+ids.wa+'/notes',{title:'Extra '+i},alice,201)
assert.equal((await game(alice)).total,56)
const purchases=await Promise.all([game(alice,purchase),game(alice,purchase)])
assert.equal(purchases.filter(r=>r.message==='Fire note unlocked!').length,1)
a=await game(alice)
assert.equal(a.items.find(n=>n.id===ids.a).rate,500)
assert.equal(a.items.find(n=>n.id===ids.a).level,3)
assert(a.bank>=funds-48000&&a.bank<funds-48000+10000)
assert.equal((await game(alice,{kind:'open',id:ids.foreign})).awarded,0)
assert.equal((await game(alice,{kind:'buy',id:ids.foreign,level:1})).message,'Note unavailable. Refresh the game.')
assert.equal((await game(bob)).items[0].level,0)
for(const size of [0,100]){
 const content={type:'doc',content:[size?{type:'paragraph',content:[{type:'text',text:'x'.repeat(size)}]}:{type:'paragraph'}]}
 const response=await fetch('http://127.0.0.1:3000/api/workspaces/'+ids.wa+'/notes/'+ids.a,{
   method:'PATCH',headers:{cookie:alice,origin,'Content-Type':'application/json'},body:JSON.stringify({content})})
 assert.equal(response.status,200)
 const item=(await game(alice)).items.find(x=>x.id===ids.a)
 assert.equal(item.rate,size?501:0)
 assert.equal(item.level,3)
}
await request('/api/workspaces/'+ids.wa+'/sparks',sync,alice,409)
// Check RLS using the real session authentication function, independently of route filters.
const pool=new Pool({connectionString:process.env.DATABASE_URL})
const client=await pool.connect()
try{
 await client.query('BEGIN')
 const token=alice.split('=')[1]
 const hash=createHash('sha256').update(token).digest('hex')
 const auth=await client.query('SELECT auth.authenticate_session($1) AS authenticated',[hash])
 assert.equal(auth.rows[0].authenticated,true)
 const count=await client.query('SELECT count(*)::int AS n FROM public.study_sparks_accounts')
 assert.equal(count.rows[0].n,1)
 const denied=await client.query("UPDATE public.study_sparks_accounts SET state='{}' WHERE owner_id<>auth.current_app_user_id()")
 assert.equal(denied.rowCount,0)
 await client.query('ROLLBACK')
}finally{client.release();await pool.end()}
console.log('PASS live API on disposable database: legacy merge, cross-workspace graph, account privacy, locked purchases, cooldown, origin, authentication and old-client guard')
