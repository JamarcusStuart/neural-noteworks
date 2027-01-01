import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {SessionVault} from '../desktop/sessionVault.mjs'
import {RemoteClient} from '../desktop/server.mjs'
import {DesktopController} from '../desktop/controller.mjs'
import {uuid,json,readJSON} from '../desktop/storage.mjs'
import {testRenderer} from './pdf-fixture.mjs'
const a='https://notes.example.test:1999',b='https://second.example.test',token='a'.repeat(64),account=uuid()
function vaultCrypto(backend='kwallet6'){
 const key=randomBytes(32)
 return {isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>backend,
 encryptString(s){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,c.update(s,'utf8'),c.final(),c.getAuthTag()])},
 decryptString(buf){const d=createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));d.setAuthTag(buf.subarray(-16));return Buffer.concat([d.update(buf.subarray(12,-16)),d.final()]).toString('utf8')}}
}
function tmp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nn-accounts-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir}
test('exact password, verified native website sign-in, secure restart, host isolation, logout and no plaintext fallback',async t=>{
 const dir=tmp(t),vault=new SessionVault(dir,vaultCrypto(),{platform:'linux'})
 let invalid=false,loginCalls=0,expectedPassword=' Space-preserved! '
 const fake=async(u,o)=>{
  assert.equal(u.origin,a);assert.equal(o.headers.get('origin'),a)
  if(u.pathname==='/api/auth/login'){
   loginCalls++
   const data=JSON.parse(o.body)
   assert.equal(data.email,'you@example.test');assert.equal(data.password,expectedPassword)
   return invalid?json({error:'Invalid email or password'},401):new Response('{"authenticated":true}',{headers:{'content-type':'application/json','set-cookie':'neural_session='+token+'; Path=/; HttpOnly; Secure; SameSite=Lax'}})
  }
  assert.equal(o.headers.get('cookie'),'neural_session='+token)
  if(u.pathname==='/api/auth/me')return invalid?json({error:'Authentication required'},401):json({authenticated:true,userId:account})
  if(u.pathname==='/api/auth/logout')return json({authenticated:false})
  return json({},404)
 }
 const remote=new RemoteClient(a,fake,vault)
 assert.equal((await remote.signIn({email:' you@example.test ',password:expectedPassword},true)).remembered,true)
 assert.equal(remote.account,account)
 assert(!fs.readFileSync(vault.file(a)).includes(Buffer.from(token)))
 assert.equal(new RemoteClient(b,fake,vault).token,'')
 remote.reset({forget:false})
 const next=new RemoteClient(a,fake,vault);assert.equal(next.token,token)
 await next.get('/api/auth/me')
 await next.request('/api/auth/logout',{method:'POST'})
 assert.equal(vault.read(a),'')
 assert.equal((await next.signIn({},true,async origin=>{assert.equal(origin,a);return token})).remembered,true)
 assert.equal(loginCalls,1)
 invalid=true;await assert.rejects(next.get('/api/auth/me'));assert.equal(vault.read(a),'')
 await assert.rejects(next.signIn({email:'you@example.test',password:expectedPassword},true),/HTTP 401/)
 assert.equal(loginCalls,2)
 const insecure=new SessionVault(dir,vaultCrypto('basic_text'),{platform:'linux'})
 assert.equal(insecure.available(),false);assert.equal(insecure.save(a,token),false);assert.equal(insecure.read(a),'')
})
test('selected local import only, images remapped, folders and links, account check and safe partial failure',async t=>{
 const root=tmp(t),remoteSpaces=[],remoteFolders=[],remoteNotes=[],remoteLinks=[],uploads=[]
 let fail=false,logins=0
 const fake=async(u,o)=>{
  assert.equal(u.origin,a);assert.equal(o.headers.get('origin'),a)
  const p=u.pathname,m=o.method
  if(p==='/api/health')return json({status:'ok',database:'connected'})
  assert.equal(o.headers.get('cookie'),'neural_session='+token)
  if(p==='/api/auth/me')return json({authenticated:true,userId:account})
  if(p==='/api/personal')return json({email:'you@example.test'})
  const data=o.body instanceof FormData?null:o.body?JSON.parse(o.body):null
  if(p==='/api/workspaces'&&m==='POST'){const w={id:uuid(),name:data.name};remoteSpaces.push(w);return json({workspace:w},201)}
  const match=/^\/api\/workspaces\/([^/]+)(.*)$/.exec(p)
  assert(match);const [,workspaceId,route]=match
  if(route==='/folders'){const f={id:uuid(),workspaceId,...data};remoteFolders.push(f);return json({folder:f},201)}
  if(route==='/notes'){
   if(fail)return json({error:'quota'},413)
   const n={id:uuid(),workspaceId,...data};remoteNotes.push(n);return json({note:n},201)
  }
  if(route==='/links'){remoteLinks.push(data);return json({link:{id:uuid()}},201)}
  if(route.endsWith('/attachments')){
   assert(o.body instanceof FormData);const file=o.body.get('file'),id=uuid();uploads.push({id,size:file.size});return json({attachment:{id,kind:'image'}},201)
  }
  if(m==='PATCH'&&route.startsWith('/notes/')){
   const n=remoteNotes.find(n=>route==='/notes/'+n.id);Object.assign(n,data);return json({note:n})
  }
  if(m==='PUT'&&route==='/organizer')return json({revision:1})
  return json({},404)
 }
 const c=new DesktopController({root,configFile:path.join(root,'config.json'),fetchImpl:fake,browserSignIn:async()=>{logins++;return token},renderPDF:testRenderer,importPause:0})
 async function get(route,method='GET',body,status=200){
  const r=await c.dispatch(new Request('https://desktop.test'+route,{method,body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body),headers:body&&!(body instanceof FormData)?{'content-type':'application/json'}:{}}))
  assert.equal(r.status,status,await r.clone().text());return r.json()
 }
 const w=(await get('/api/workspaces','POST',{name:'Local class'},201)).workspace,base='/api/workspaces/'+w.id
 const f=(await get(base+'/folders','POST',{name:'Chapter 1',color:'#83def4'},201)).folder
 const n1=(await get(base+'/notes','POST',{title:'Selected one',folderId:f.id},201)).note
 const n2=(await get(base+'/notes','POST',{title:'Selected two'},201)).note
 const n3=(await get(base+'/notes','POST',{title:'Private never upload'},201)).note
 const form=new FormData();form.append('file',new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')],{type:'image/png'}),'image.png')
 const aid=(await get(base+'/notes/'+n1.id+'/attachments','POST',form,201)).attachment.id
 await get(base+'/notes/'+n1.id,'PATCH',{content:{type:'doc',content:[{type:'noteMedia',attrs:{kind:'image',attachmentId:aid}}]}})
 await get(base+'/links','POST',{sourceId:n1.id,targetId:n2.id},201)
 await get(base+'/links','POST',{sourceId:n1.id,targetId:n3.id},201)
 const localPath=c.local.fileFor(await c.local.work(w.id),n1),original=fs.readFileSync(localPath)
 await get('/desktop/config','POST',{mode:'server',server:a,redundant:false})
 await get('/desktop/sign-in','POST',{method:'browser',remember:false})
 assert.equal(logins,1)
 const list=await get('/desktop/import-list')
 assert.equal(list.account,account);assert.equal(list.workspaces[0].notes.length,3)
 await get('/desktop/import-notes','POST',{account:uuid(),server:a,notes:[n1.id]},409)
 assert.equal(remoteSpaces.length,0)
 const result=await get('/desktop/import-notes','POST',{account,server:a,notes:[n1.id,n2.id]})
 assert.equal(result.state,'complete');assert.equal(result.completed,2)
 assert.deepEqual(remoteNotes.map(n=>n.title),['Selected one','Selected two'])
 assert.equal(remoteNotes[0].folderId,remoteFolders[0].id)
 assert.equal(remoteNotes[0].content.content[0].attrs.attachmentId,uploads[0].id)
 assert.notEqual(uploads[0].id,aid);assert.equal(remoteLinks.length,1)
 assert.deepEqual(remoteLinks[0],{sourceId:remoteNotes[0].id,targetId:remoteNotes[1].id})
 assert.deepEqual(fs.readFileSync(localPath),original)
 assert.equal(readJSON(path.join(root,'local','.import-receipts',result.id+'.json')).state,'complete')
 fail=true
 const partial=await get('/desktop/import-notes','POST',{account,server:a,notes:[n3.id]})
 assert.equal(partial.state,'partial');assert.equal(partial.completed,0);assert.equal(remoteNotes.length,2);assert.deepEqual(fs.readFileSync(localPath),original)
})
