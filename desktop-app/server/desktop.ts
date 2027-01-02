import type {FastifyInstance} from 'fastify'
import {randomBytes} from 'node:crypto'
import {pool,authPool} from '../db/client.js'
import {withAuthenticatedTransaction} from '../db/transaction.js'
import {hash} from '../google-identity.js'
import {Codes} from './pairing.js'
export function desktopRoutes(app:FastifyInstance,ttl:number){
 const codes=new Codes()
 const opts={config:{rateLimit:{max:10,timeWindow:'1 minute'}}}
 app.get('/api/auth/desktop',async(_,reply)=>{
  const nonce=randomBytes(18).toString('base64')
  return reply.header('Cache-Control','no-store').header('Referrer-Policy','no-referrer')
   .header('Content-Security-Policy',`default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'`)
   .type('text/html; charset=utf-8').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect desktop</title>
<style nonce="${nonce}">body{background:#17191c;color:#eee;font:16px/1.55 system-ui;margin:10vh auto;padding:24px;max-width:460px}main{padding:26px;border:1px solid #41454c;border-radius:18px;background:#232629}a,b{color:#60decb}button,input{box-sizing:border-box;width:100%;font:inherit;border:0;border-radius:8px;padding:12px;background:#60decb;color:#10221f;cursor:pointer}input{background:#101416;color:white;font:14px monospace;margin-top:16px}</style>
<main><b>Neural Noteworks</b><h1>Connect desktop</h1>
<p><a href="/" target="_blank" rel="noopener noreferrer">Sign in with Google or your existing account ↗</a> in a new tab. Check the account there, then return here.</p>
<p>This code grants access to your notes. Only paste it into your own desktop app connected to this same server. Never share it.</p>
<button id="issue">Generate one-time code</button><input id="code" hidden readonly aria-label="Desktop code"><p id="msg" role="status"></p></main>
<script nonce="${nonce}">
const button=document.querySelector('#issue'),box=document.querySelector('#code'),message=document.querySelector('#msg')
let timer
function clear(){clearTimeout(timer);box.hidden=true;box.value='';message.textContent=''}
window.addEventListener('pagehide',clear)
box.onclick=()=>box.select()
button.onclick=async()=>{clear();button.disabled=true
try{const r=await fetch('/api/auth/desktop/code',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
if(!r.ok){message.textContent=r.status===429?'Wait a minute before retrying.':'Sign in on this server first, then retry.';return}
box.value=(await r.json()).code;box.hidden=false;box.select();message.textContent='Copy now. Expires in 60 seconds.'
timer=setTimeout(()=>{clear();message.textContent='Code expired.'},60000)
}catch{message.textContent='Could not reach server.'}finally{button.disabled=false}}
</script>`)
 })
 app.post('/api/auth/desktop/code',opts,async(req,reply)=>{
  reply.header('Cache-Control','no-store')
  if(!process.env.APP_ORIGIN||req.headers.origin!==process.env.APP_ORIGIN)return reply.code(403).send()
  const token=req.cookies.neural_session
  if(!token||!/^[a-f0-9]{64}$/.test(token))return reply.code(401).send()
  const parent=hash(token)
  try{await withAuthenticatedTransaction(pool,parent,async()=>true)}
  catch{return reply.code(401).send()}
  const code=codes.issue(parent)
  return code?{code}:reply.code(503).send()
 })
 app.post('/api/auth/desktop/exchange',opts,async(req,reply)=>{
  reply.header('Cache-Control','no-store')
  if(!process.env.APP_ORIGIN||req.headers.origin!==process.env.APP_ORIGIN)return reply.code(403).send()
  const parent=codes.consume((req.body as {code?:unknown}|null)?.code)
  if(!parent)return reply.code(401).send()
  const token=randomBytes(32).toString('hex'),expires=new Date(Date.now()+ttl*1000)
  try{
   const result=await authPool.query('SELECT auth.desktop_session($1,$2,$3::timestamptz) AS id',[parent,hash(token),expires])
   if(!result.rows[0]?.id)return reply.code(401).send()
   reply.setCookie('neural_session',token,{httpOnly:true,secure:true,path:'/',sameSite:'lax',expires})
   return {ok:true}
  }catch{return reply.code(503).send()}
 })
}
