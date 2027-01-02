import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {testRenderer} from './pdf-fixture.mjs'
import {uuid,json} from '../desktop/storage.mjs'
import {DesktopController} from '../desktop/controller.mjs'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'nn-desktop-browser-'))
const origin='https://notes.example.test:1999',token='a'.repeat(64),account=uuid(),spaces=[],notes=[]
let authCalls=0
const fake=async(u,o)=>{
  assert.equal(u.origin,origin)
  if(u.pathname==='/api/health')return json({status:'ok',database:'connected'})
  if(u.pathname==='/api/auth/login'){
    authCalls++
    assert.deepEqual(JSON.parse(o.body),{email:'browser@example.test',password:' exact password '})
    return new Response('{"authenticated":true}',{headers:{'content-type':'application/json','set-cookie':'neural_session='+token+'; HttpOnly; Secure; Path=/'}})
  }
  if(o.headers.get('cookie')!=='neural_session='+token)return json({error:'Authentication required'},401)
  const route=u.pathname
  if(route==='/api/auth/me')return json({authenticated:true,userId:account})
  if(route==='/api/legal')return json({account,version:'v1',acceptedAt:'2026-01-01T00:00:00Z'})
  if(route==='/api/personal')return json({email:'browser@example.test'})
  if(route==='/api/workspaces'){
    if(o.method==='GET')return json({workspaces:spaces})
    const workspace={id:uuid(),name:JSON.parse(o.body).name};spaces.push(workspace);return json({workspace},201)
  }
  if(route.endsWith('/notes')&&o.method==='POST'){const note={id:uuid(),workspaceId:route.split('/')[3],...JSON.parse(o.body)};notes.push(note);return json({note},201)}
  if(route==='/api/auth/logout')return json({authenticated:false})
  return json({},404)
}
const controller=new DesktopController({root,configFile:path.join(root,'config.json'),renderPDF:testRenderer,fetchImpl:fake,importPause:0,browserSignIn:async()=>token})
const dist=path.resolve('frontend/dist')
const errors=[]
const server=http.createServer(async (req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost')
  if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/desktop/')){
    const chunks=[];for await(const x of req)chunks.push(x)
    const options={method:req.method,headers:req.headers}
    if(!['GET','HEAD'].includes(req.method))options.body=Buffer.concat(chunks)
    const r=await controller.dispatch(new Request('http://localhost'+req.url,options))
    res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return
  }
  const p=path.resolve(dist,'.'+(url.pathname==='/'?'/index.html':url.pathname)),type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'}[path.extname(p)]||'application/octet-stream'
  assert(p.startsWith(dist+path.sep));res.writeHead(200,{'content-type':type});res.end(fs.readFileSync(p))
 }catch(e){res.writeHead(500);res.end(String(e));errors.push(String(e))}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']})
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.getByRole('heading',{name:'Select a workspace'}).waitFor()
 await page.getByRole('button',{name:/Local storage.*Change/}).click()
 await page.getByRole('heading',{name:'Storage & sync'}).waitFor()
 await page.getByRole('button',{name:/Server library/}).click()
 await page.getByLabel('Server address').fill('https://notes.example.test:1999')
 await page.getByText('Redundant notes',{exact:true}).waitFor()
 await page.getByRole('button',{name:'Close storage settings'}).click()
 await page.getByPlaceholder('Workspace name').fill('Desktop research')
 await page.getByRole('button',{name:'Create workspace',exact:true}).click()
 await page.getByRole('button',{name:'New Note',exact:true}).first().click()
 await page.getByPlaceholder('What are you thinking about?').fill('Offline note')
 await page.getByRole('button',{name:/create note/i,exact:false}).last().click()
 await page.locator('.tiptap[contenteditable=true]').waitFor()
 await page.locator('.tiptap[contenteditable=true]').click()
 await page.keyboard.type('Persisted offline research from the original rich text editor.')
 await page.waitForTimeout(1500)
 const workspaces=await controller.local.all()
 assert.equal(workspaces.length,1);assert.equal(workspaces[0].notes.size,1)
 assert(JSON.stringify([...workspaces[0].notes.values()][0].content).includes('Persisted offline research'))
 await page.reload()
 await page.getByRole('button',{name:/Desktop research/}).first().click()
 await page.getByText('Offline note',{exact:true}).first().click()
 await page.locator('.tiptap[contenteditable=true]').waitFor()
 assert((await page.locator('.tiptap[contenteditable=true]').innerText()).includes('Persisted offline research'))
 // Check settings and storage controls from the actual application shell.
 await page.getByRole('button',{name:'Settings',exact:true}).first().click()
 await page.getByRole('button',{name:'Storage & sync',exact:true}).click()
 await page.getByRole('heading',{name:'Storage & sync'}).waitFor()
 await page.getByRole('button',{name:/Server library/}).click()
 await page.getByLabel('Server address').fill(origin)
 await page.getByRole('button',{name:'Apply storage settings'}).click()
 await page.getByRole('heading',{name:'Welcome back'}).waitFor()
 // Simulate a password manager that writes DOM values without React input events.
 await page.locator('#backend-email').evaluate(el=>{el.value='browser@example.test'})
 await page.locator('#backend-password').evaluate(el=>{el.value=' exact password '})
 await page.getByRole('button',{name:'Sign in',exact:true}).click()
 await page.getByRole('heading',{name:'Select a workspace'}).waitFor()
 assert.equal(authCalls,1)
 await page.getByRole('button',{name:/Import local notes/}).click()
 await page.getByText('Offline note',{exact:true}).waitFor()
 await page.getByLabel('Offline note',{exact:true}).check()
 await page.getByLabel('I want to upload these selected notes and their media to this account.').check()
 await page.getByRole('button',{name:'Import 1 notes'}).click()
 await page.getByText('Import complete',{exact:true}).waitFor()
 assert.equal(notes.length,1);assert.equal(notes[0].title,'Offline note')
 await page.getByRole('button',{name:'Return to workspaces'}).click()
 await page.getByRole('button',{name:/Desktop research — Imported/}).first().waitFor()
 await page.getByRole('button',{name:'Sign out',exact:true}).click()
 await page.getByRole('heading',{name:'Welcome back'}).waitFor()
 await page.getByRole('button',{name:'Sign in on the server website'}).click()
 await page.getByRole('heading',{name:'Select a workspace'}).waitFor()
 if(process.env.SCREENSHOT)await page.screenshot({path:process.env.SCREENSHOT})
 assert.equal(errors.length,0,errors.join('\n'))
 console.log('PASS real frontend: offline startup, autosave, restart, autofill-safe login, consented import, sign-out and server sign-in path')
}finally{await browser.close();server.close();fs.rmSync(root,{recursive:true,force:true})}
