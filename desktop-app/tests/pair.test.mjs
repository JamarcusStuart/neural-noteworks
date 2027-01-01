import test from 'node:test'
import assert from 'node:assert/strict'
import {RemoteClient} from '../desktop/server.mjs'
test('desktop exchange, verified session, replay and incomplete code',async()=>{
 let count=0
 const c=new RemoteClient('https://notes.example.test',async (url,opt)=>{
   assert.equal(opt.redirect,'error')
   assert.equal(opt.headers.get('origin'),url.origin)
   if(url.pathname==='/api/auth/me'){
    assert.equal(opt.headers.get('cookie'),'neural_session='+'a'.repeat(64))
    return Response.json({authenticated:true,userId:'12345678-1234-4123-8123-123456789012'})
   }
   assert.equal(url.pathname,'/api/auth/desktop/exchange')
   assert.equal(JSON.parse(opt.body).code,'x'.repeat(43))
   if(count++)return new Response(null,{status:401})
   return Response.json({ok:true},{headers:{'set-cookie':'neural_session='+'a'.repeat(64)+'; HttpOnly; Secure'}})
 })
 const login=code=>c.signIn({method:'pair',code},false)
 await assert.rejects(login('short'))
 assert.equal((await login('x'.repeat(43))).authenticated,true)
 await assert.rejects(login('x'.repeat(43)))
 assert.equal(c.token,'')
})
