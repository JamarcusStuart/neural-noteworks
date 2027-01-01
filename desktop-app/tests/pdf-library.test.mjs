import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {LocalLibrary} from '../desktop/local.mjs'
import {uuid,stamp,writeJSON,emptyOrg,atomic} from '../desktop/storage.mjs'
import {readNotePDF, noteHTML} from '../desktop/pdf.mjs'
import {testRenderer} from './pdf-fixture.mjs'
async function api(lib,route,method='GET',data,status=200){
 const r=await lib.handle(new Request('https://desktop.test'+route,{method,...(data?{headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{})}))
 assert.equal(r.status,status,await r.clone().text());return r.json()
}
const doc=t=>({type:'doc',content:[{type:'paragraph',attrs:{leading:'1.75',textAlign:'center'},content:[{type:'text',text:t,marks:[{type:'bold'},{type:'textStyle',attrs:{fontSize:'24px',color:'#2468ac',fontFamily:'Georgia'}}]}]}]})
test('migrate UUID JSON library to named PDF folders with exact editable source, title collisions, rename, move, restart and no destructive overwrite',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nn-migrate-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const wid=uuid(),fid=uuid(),nid=uuid(),time=stamp(),w={id:wid,name:'Electrical Engineering',createdAt:time,updatedAt:time,folders:[{id:fid,name:'Circuits',color:'#83def4',workspaceId:wid}],links:[],organizer:emptyOrg()}
 const n={id:nid,workspaceId:wid,folderId:fid,title:'Ohm’s Law',color:'#83def4',createdAt:time,updatedAt:time,content:doc('V = I × R')}
 const old=path.join(root,'workspaces',wid)
 writeJSON(path.join(old,'workspace.json'),w);writeJSON(path.join(old,'notes',nid+'.json'),n)
 let lib=new LocalLibrary(root,{renderPDF:testRenderer})
 await api(lib,'/api/workspaces')
 const workspace=path.join(root,'workspaces','Electrical Engineering'),folder=path.join(workspace,'notes','Circuits'),first=path.join(folder,'Ohm’s Law.pdf')
 assert(!fs.existsSync(old));assert.deepEqual(await readNotePDF(first),n)
 assert.equal(fs.readdirSync(folder).length,1);assert.equal(fs.readdirSync(path.join(root,'.migration-backups',wid)).length,1)
 assert(!fs.readdirSync(path.join(workspace,'notes')).some(f=>f.endsWith('.json')))
 const base='/api/workspaces/'+wid
 const duplicate=(await api(lib,base+'/notes','POST',{title:n.title,folderId:fid,content:doc('Different')},201)).note
 assert(fs.existsSync(path.join(folder,'Ohm’s Law (2).pdf')))
 const outsider=path.join(folder,'Foreign.pdf');atomic(outsider,'user file')
 const conflict=(await api(lib,base+'/notes','POST',{title:'Foreign',folderId:fid},201)).note
 assert(fs.existsSync(path.join(folder,'Foreign (2).pdf')));assert.equal(fs.readFileSync(outsider,'utf8'),'user file')
 await api(lib,base+'/notes/'+nid,'PATCH',{title:'Voltage / current',content:doc('New words')})
 const renamed=path.join(folder,'Voltage - current.pdf')
 assert(!fs.existsSync(first));assert.equal((await readNotePDF(renamed)).title,'Voltage / current')
 await api(lib,base+'/notes/'+nid,'PATCH',{content:doc('Updated in place')})
 assert.equal((await readNotePDF(renamed)).content.content[0].content[0].text,'Updated in place')
 await api(lib,base+'/folders/'+fid,'PATCH',{name:'Electronics',color:'#83def4'})
 assert(fs.existsSync(path.join(workspace,'notes','Electronics','Voltage - current.pdf')))
 assert(fs.existsSync(outsider),'unmanaged files are left alone')
 await api(lib,base+'/notes/'+nid,'PATCH',{folderId:null})
 assert(fs.existsSync(path.join(workspace,'notes','Voltage - current.pdf')))
 await api(lib,base,'PATCH',{name:'Physics'})
 const newWorkspace=path.join(root,'workspaces','Physics')
 assert(!fs.existsSync(workspace));assert(fs.existsSync(path.join(newWorkspace,'notes','Voltage - current.pdf')))
 lib=new LocalLibrary(root,{renderPDF:testRenderer})
 assert.equal((await api(lib,base+'/notes')).notes.length,3)
 assert.equal((await api(lib,base+'/notes/'+duplicate.id)).note.title,n.title)
 await api(lib,base+'/notes/'+conflict.id,'DELETE')
 assert.equal((await api(lib,base+'/notes')).notes.length,2)
})
test('failed PDF generation never acknowledges a failed save or destroys the previous PDF',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nn-pdf-failure-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 let broken=false;const lib=new LocalLibrary(root,{renderPDF:async html=>{if(broken)throw Error('Print failed');return testRenderer(html)}})
 const w=(await api(lib,'/api/workspaces','POST',{name:'Workspace'},201)).workspace
 const base='/api/workspaces/'+w.id
 const n=(await api(lib,base+'/notes','POST',{title:'Safe',content:doc('Original')},201)).note
 const file=path.join(root,'workspaces','Workspace','notes','Safe.pdf'),bytes=fs.readFileSync(file)
 broken=true;await api(lib,base+'/notes/'+n.id,'PATCH',{title:'Failed rename',content:doc('Lost?')},500)
 assert.deepEqual(fs.readFileSync(file),bytes)
 assert.equal((await api(lib,base+'/notes/'+n.id)).note.title,'Safe')
 assert(!fs.existsSync(path.join(path.dirname(file),'Failed rename.pdf')))
})
test('PDF HTML uses escaped content, preserves styles and prevents externally loaded images',()=>{
 const n={title:'<script>bad()</script>',content:doc('α + β < 10')}
 n.content.content.push({type:'image',attrs:{src:'https://example.test/private.png',alt:'External'}},{type:'printBreak'},{type:'deskGrid',attrs:{title:'Chart',mode:'bar',rows:[['A','B'],['Cell','2']],ink:'#9e8cef'}})
 const html=noteHTML(n,'/none')
 assert(html.includes('&lt;script&gt;'));assert(!html.includes('<script>'));assert(!html.includes('https://example.test'))
 for(const part of ['α + β &lt; 10','font-size:24px','text-align:center','line-height:1.75','<strong>','<svg','<table','page-break'])assert(html.includes(part),part)
})
