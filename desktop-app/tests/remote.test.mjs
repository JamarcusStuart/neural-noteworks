import {readNotePDF} from '../desktop/pdf.mjs'
import {testRenderer} from './pdf-fixture.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {DesktopController} from '../desktop/controller.mjs'
import {originOf} from '../desktop/server.mjs'
import {uuid,json,readJSON} from '../desktop/storage.mjs'
const token='a'.repeat(64),origin='https://notes.example.test:1999',userId=uuid(),wid=uuid(),nid=uuid(),aid=uuid()
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')
const workspace={id:wid,name:'Server',createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z'}
const note={id:nid,workspaceId:wid,folderId:null,title:'Original',color:'#83def4',createdAt:workspace.createdAt,updatedAt:workspace.updatedAt,content:{type:'doc',content:[{type:'paragraph'},{type:'noteMedia',attrs:{kind:'image',attachmentId:aid}}]}}
test('HTTPS proxy origin, auth isolation, backup, failed refresh, restore and local/server separation',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nn-remote-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 let mediaReads=0,broken=false,mode='normal'
 const fake=async (u,opts)=>{
   assert.equal(u.origin,origin);assert.equal(opts.headers.get('origin'),origin);assert.equal(opts.redirect,'error')
   const p=u.pathname
   if(p==='/api/health')return json({status:'ok',database:'connected'})
   if(p==='/api/auth/login')return new Response(JSON.stringify({authenticated:true}),{headers:{'content-type':'application/json','set-cookie':'neural_session='+token+'; HttpOnly; Secure; Path=/'}})
   if(opts.headers.get('cookie')!=='neural_session='+token)return json({error:'Authentication required'},401)
   if(p==='/api/auth/me')return json({authenticated:true,userId})
   if(p==='/api/workspaces')return json({workspaces:[workspace]})
   if(p==='/api/atlas')return json({spaces:[workspace],notes:[],links:[],bridges:[]})
   if(p.endsWith('/folders'))return json({folders:[]})
   if(p.endsWith('/links'))return json({links:[]})
   if(p.endsWith('/organizer'))return json({revision:0,stars:[],parents:{},groups:[]})
   if(p.endsWith('/notes'))return broken?json({error:'Unavailable'},503):json({notes:[note]})
   if(p.endsWith('/notes/'+nid)&&opts.method==='PATCH'){Object.assign(note,JSON.parse(opts.body));return json({note})}
   if(p.endsWith('/media')){mediaReads++;return new Response(png,{headers:{'content-type':'image/png'}})}
   if(p==='/api/html')return new Response('<script>alert(1)</script>',{headers:{'content-type':'text/html'}})
   if(p==='/api/auth/logout')return json({authenticated:false})
   return json({},404)
 }
 const ctl=new DesktopController({root,configFile:path.join(root,'config.json'),fetchImpl:fake,mirrorPause:0,renderPDF:testRenderer})
 function req(route,method='GET',data){return ctl.dispatch(new Request('https://desktop.test'+route,{method,headers:data?{'content-type':'application/json'}:{},...(data?{body:JSON.stringify(data)}:{})}))}
 async function get(route,method,data,status=200){const r=await req(route,method,data);assert.equal(r.status,status,await r.clone().text());return r.json()}
 const local=(await get('/api/workspaces','POST',{name:'Private local'},201)).workspace
 await get('/desktop/config','POST',{mode:'server',server:origin,redundant:true})
 await get('/api/workspaces','GET',undefined,401)
 const login=await req('/api/auth/login','POST',{email:'example@example.test',password:'not-a-real-password'})
 assert.equal(login.status,200);assert.equal(login.headers.get('set-cookie'),null)
 await get('/api/auth/me')
 await get('/api/workspaces/'+wid+'/notes/'+nid,'PATCH',{title:'Saved remotely'})
 assert.equal((await readNotePDF(path.join(ctl.mirror.accountRoot(userId),'recent-saves',wid,nid,'Saved remotely.pdf'))).title,'Saved remotely')
 await ctl.backup()
 const status=ctl.status()
 assert.equal(status.backup.state,'complete');assert.equal(status.backups[0].notes,1)
 const account=ctl.mirror.accountRoot(userId),index=readJSON(path.join(account,'index.json'))
 const snap=path.join(account,index.snapshot)
 assert.equal((await readNotePDF(path.join(snap,'workspaces','Server','notes','Saved remotely.pdf'))).title,'Saved remotely')
 assert.deepEqual(fs.readFileSync(path.join(snap,'workspaces','Server','.media',nid,aid+'.png')),png)
 assert.equal(mediaReads,1)
 await ctl.backup();assert.equal(mediaReads,1)
 const successful=readJSON(path.join(account,'index.json'))
 broken=true;await assert.rejects(ctl.backup());assert.deepEqual(readJSON(path.join(account,'index.json')),successful)
 await get('/api/html','GET',undefined,502)
 const remote=ctl.remote
 await get('/desktop/config','POST',{mode:'local',server:origin,redundant:true})
 assert.equal(remote.token,'')
 assert.deepEqual((await get('/api/workspaces')).workspaces.map(w=>w.id),[local.id])
 const restored=await get('/desktop/restore','POST',{key:status.backups[0].key})
 assert.equal(restored.notes,1);assert.equal(restored.workspaces,1)
 const spaces=(await get('/api/workspaces')).workspaces;assert.equal(spaces.length,2)
 const copy=spaces.find(w=>w.id!==local.id)
 const [n]=(await get('/api/workspaces/'+copy.id+'/notes')).notes
 assert.notEqual(n.id,nid);assert.equal(n.title,'Saved remotely')
 assert.deepEqual(Buffer.from(await (await req('/api/workspaces/'+copy.id+'/notes/'+n.id+'/attachments/'+aid+'/media')).arrayBuffer()),png)
 assert(!fs.readFileSync(path.join(root,'config.json'),'utf8').includes(token))
})
test('HTTPS only, no credentials/path/query/redirect to another origin',()=>{
 for(const bad of ['http://example.test','https://u:p@example.test','https://example.test/foo','https://example.test?x=1','file:///tmp'])assert.throws(()=>originOf(bad))
 assert.equal(originOf(origin+'/'),origin)
})
