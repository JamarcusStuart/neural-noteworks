import {testRenderer} from './pdf-fixture.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {LocalLibrary} from '../desktop/local.mjs'
import {uuid} from '../desktop/storage.mjs'
const payload=text=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text}]}]})
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')
function request(lib,route,method='GET',body,headers={}){
  return lib.handle(new Request('https://desktop.test'+route,{method,headers:{...headers,...(body instanceof FormData?{}:body?{'content-type':'application/json'}:{})},...(body?{body:body instanceof FormData?body:JSON.stringify(body)}:{})}))
}
async function result(lib,route,method,body,status=200){
 const r=await request(lib,route,method,body);assert.equal(r.status,status,await r.clone().text());return r.json()
}
test('offline workspace, note, media, collections, graph, calendar, persistence and safe deletion',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'noteworks-test-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 let lib=new LocalLibrary(root,{renderPDF:testRenderer})
 assert.equal((await result(lib,'/api/auth/me')).authenticated,true)
 const w=(await result(lib,'/api/workspaces','POST',{name:'Local'},201)).workspace
 const w2=(await result(lib,'/api/workspaces','POST',{name:'Other'},201)).workspace
 const base='/api/workspaces/'+w.id,other='/api/workspaces/'+w2.id
 const folder=(await result(lib,base+'/folders','POST',{name:'Class',color:'#83def4'},201)).folder
 const n=(await result(lib,base+'/notes','POST',{title:'A',folderId:folder.id,content:payload('x'.repeat(50))},201)).note
 const n2=(await result(lib,base+'/notes','POST',{title:'B'},201)).note
 const n3=(await result(lib,other+'/notes','POST',{title:'C'},201)).note
 const file=path.join(root,'workspaces','Local','notes','Class','A.pdf')
 assert(fs.existsSync(file))
 for(let i=0;i<20;i++)await result(lib,base+'/notes/'+n.id,'PATCH',{content:payload('edited '+i)})
 assert.equal(fs.readdirSync(path.dirname(file)).length,1)
 const form=new FormData();form.append('file',new Blob([png],{type:'image/png'}),'test.png')
 const img=await request(lib,base+'/notes/'+n.id+'/attachments','POST',form)
 assert.equal(img.status,201);const {attachment}=await img.json()
 const mediaPath=base+'/notes/'+n.id+'/attachments/'+attachment.id+'/media'
 const range=await request(lib,mediaPath,'GET',undefined,{range:'bytes=0-7'})
 assert.equal(range.status,206);assert.deepEqual(Buffer.from(await range.arrayBuffer()),png.subarray(0,8))
 assert.equal((await request(lib,other+'/notes/'+n3.id+'/attachments/'+attachment.id+'/media')).status,404)
 const report=await result(lib,base+'/organizer')
 const group={id:uuid(),name:'Collected',members:[n.id],query:'',days:0}
 await result(lib,base+'/organizer','PUT',{revision:report.revision,stars:[n.id],groups:[group],parents:{}})
 await result(lib,base+'/organizer','PUT',{revision:0,stars:[],groups:[],parents:{}},409)
 await result(lib,base+'/links','POST',{sourceId:n.id,targetId:n2.id},201)
 await result(lib,'/api/atlas/note-links','PUT',{a:n.id,b:n3.id,connected:true})
 assert.equal((await result(lib,'/api/atlas')).bridges.length,1)
 const event={date:'2026-12-31',startTime:'09:00',endTime:'10:00',color:'#83def4',title:'Study',description:''}
 await result(lib,'/api/calendar','POST',{action:'add',key:uuid(),event})
 await result(lib,'/api/preferences','PUT',{theme:'Midnight',accent:'Cyan'})
 await result(lib,'/api/layout','PUT',{scope:w.id,revision:null,points:[{id:n.id,x:5,y:9}]})
 await result(lib,base+'/notes/'+n.id,'PATCH',{content:payload('x'.repeat(100))})
 const game=await result(lib,'/api/sparks','POST',{kind:'sync'});assert.equal(game.tiers.length,35);assert.equal(game.items.find(x=>x.id===n.id).base,2)
 // Recreate process; no in-memory state used to restore data.
 lib=new LocalLibrary(root,{renderPDF:testRenderer})
 assert.equal((await result(lib,base+'/notes')).notes.find(x=>x.id===n.id).content.content[0].content[0].text,'x'.repeat(100))
 assert.equal((await result(lib,base+'/organizer')).groups[0].members[0],n.id)
 assert.equal((await result(lib,'/api/calendar?from=2026-12-01')).events[0].title,'Study')
 assert.equal((await result(lib,'/api/layout?scope='+w.id)).points[0].x,5)
 assert.deepEqual(Buffer.from(await (await request(lib,mediaPath)).arrayBuffer()),png)
 await result(lib,base+'/notes/'+n.id,'DELETE')
 assert.equal((await result(lib,base+'/notes')).notes.length,1)
 assert.equal((await result(lib,base+'/links')).links.length,0)
 assert(fs.readdirSync(path.join(root,'trash')).some(x=>x.startsWith(n.id)))
 await result(lib,other,'DELETE');assert.equal((await result(lib,'/api/workspaces')).workspaces.length,1)
})
