import {app,BrowserWindow,Menu,protocol,shell,nativeImage,session,dialog,safeStorage} from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {SessionVault} from './sessionVault.mjs'
import {browserSignIn} from './browserSignIn.mjs'
import {DesktopController} from './controller.mjs'
import {atomic,uuid,ApiError} from './storage.mjs'
const here=path.dirname(fileURLToPath(import.meta.url))
const dist=path.resolve(here,'../frontend/dist')
const ORIGIN='noteworks://app'
protocol.registerSchemesAsPrivileged([{scheme:'noteworks',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true,codeCache:true}}])
app.setName('Neural Noteworks')
const gotLock=app.requestSingleInstanceLock()
if(!gotLock)app.quit()
let win,controller,printWindow
const printPages=new Map(),protectedContents=new WeakSet()
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2','.json':'application/json'}
const CSP="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob: about:; object-src 'none'; base-uri 'none'; form-action 'self'"
function staticResponse(url){
  let route
  try{route=decodeURIComponent(url.pathname)}catch{return new Response('Bad path',{status:400})}
  if(route==='/')route='/index.html'
  if(route.includes('\\')||route.split('/').includes('..'))return new Response('Bad path',{status:400})
  const p=path.resolve(dist,'.'+route)
  if(!p.startsWith(dist+path.sep)||!types[path.extname(p)]||!fs.existsSync(p)||!fs.statSync(p).isFile())return new Response('Not found',{status:404})
  return new Response(fs.readFileSync(p),{headers:{'content-type':types[path.extname(p)],'content-security-policy':CSP,'x-content-type-options':'nosniff','cache-control':route.startsWith('/assets/')?'public, max-age=86400':'no-store'}})
}
function safeExternal(raw){
  try{const u=new URL(raw);if(['http:','https:','mailto:'].includes(u.protocol))void shell.openExternal(u.href)}catch{}
}
function trusted(raw){try{const u=new URL(raw);return u.protocol==='noteworks:'&&u.hostname==='app'&&!u.port&&!u.username&&!u.password}catch{return false}}
function protect(contents){
  if(protectedContents.has(contents))return
  protectedContents.add(contents)
  contents.setWindowOpenHandler(({url})=>{
    if(trusted(url)&&new URL(url).pathname==='/legal-v1.html')return {action:'allow',overrideBrowserWindowOptions:{width:800,height:720,autoHideMenuBar:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}}}
    safeExternal(url);return {action:'deny'}
  })
  contents.on('will-navigate',(e,url)=>{
    if(!trusted(url)){e.preventDefault();safeExternal(url)}
  })
  contents.on('will-redirect',(e,url)=>{if(!trusted(url))e.preventDefault()})
  contents.on('will-attach-webview',e=>e.preventDefault())
  // Existing editor prevents unload while autosaves/uploads are in flight. Honor it.
}
// Serialize the native renderer so a background backup cannot start dozens of
// Chromium windows while a local note is being saved.
let printQueue=Promise.resolve()
function renderPDF(html){
  const task=printQueue.then(async()=>{
    const id=uuid(),route='/print/'+id
    if(!printWindow||printWindow.isDestroyed())printWindow=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,javascript:false,webSecurity:true}})
    const print=printWindow
    printPages.set(route,html)
    try{
      await print.loadURL(ORIGIN+route)
      return await print.webContents.printToPDF({printBackground:true,preferCSSPageSize:true})
    }finally{printPages.delete(route)}
  })
  printQueue=task.catch(()=>{});return task
}
async function savePDF({html,title}){
  const result=await dialog.showSaveDialog(win,{title:'Export note as PDF',defaultPath:path.join(app.getPath('documents'),(title.replace(/[\\/:*?"<>|]/g,'-')||'Note')+'.pdf'),filters:[{name:'PDF document',extensions:['pdf']}]})
  if(result.canceled||!result.filePath)return {cancelled:true}
  const library=path.resolve(app.getPath('documents'),'noteworking'),target=path.resolve(result.filePath)
  // Do not let an ordinary export overwrite a managed PDF and its editable source.
  if(target===library||target.startsWith(library+path.sep))throw new ApiError(400,'Choose an export location outside Documents/noteworking.')
  atomic(target,await renderPDF(html));return {cancelled:false}
}
function createWindow(){
  win=new BrowserWindow({width:1440,height:900,minWidth:880,minHeight:640,backgroundColor:'#242426',show:false,autoHideMenuBar:true,
    icon:path.join(dist,'neural-noteworks-icon.svg'),title:'Neural Noteworks',
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,spellcheck:true,backgroundThrottling:true}})
  protect(win.webContents)
  win.once('ready-to-show',()=>win.show())
  win.on('closed',()=>{win=null;if(printWindow&&!printWindow.isDestroyed())printWindow.destroy();printWindow=null;if(process.platform!=='darwin')app.quit()})
  void win.loadURL(ORIGIN+'/')
}
if(gotLock){
 app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}})
 app.whenReady().then(()=>{
  if(!fs.existsSync(path.join(dist,'index.html')))throw Error('Build the frontend first.')
  const root=path.join(app.getPath('documents'),'noteworking')
  controller=new DesktopController({root,configFile:path.join(app.getPath('userData'),'desktop-storage.json'),reveal:p=>shell.openPath(p),savePDF,renderPDF,
    vault:new SessionVault(path.join(app.getPath('userData'),'server-sessions'),safeStorage),browserSignIn:origin=>browserSignIn(origin,win),
    normalizePhoto:bytes=>{
      const im=nativeImage.createFromBuffer(bytes)
      if(im.isEmpty())throw Error('Invalid image')
      // The profile renderer already crops to a 384px square.
      // Preserve the supplied WebP data to match the existing avatar component.
      return bytes
    }})
  session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false))
  session.defaultSession.setPermissionCheckHandler(()=>false)
  session.defaultSession.webRequest.onBeforeRequest((details,callback)=>{
    // The local UI has no reason to contact arbitrary remote hosts. Main-process
    // HTTPS requests use Node fetch and are outside the renderer's web session.
    const scheme=new URL(details.url).protocol
    callback({cancel:!['noteworks:','data:','blob:','about:'].includes(scheme)})
  })
  protocol.handle('noteworks',async request=>{
    if(!trusted(request.url))return new Response('Forbidden',{status:403})
    const url=new URL(request.url)
    if(printPages.has(url.pathname)&&request.method==='GET')return new Response(printPages.get(url.pathname),{headers:{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'none'; form-action 'none'",'cache-control':'no-store'}})
    if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/desktop/'))return controller.dispatch(request)
    if(request.method!=='GET')return new Response('Method not allowed',{status:405})
    return staticResponse(url)
  })
  const menu=[
    ...(process.platform==='darwin'?[{role:'appMenu'}]:[]),
    {label:'File',submenu:[{label:'Open notes folder',accelerator:'CmdOrCtrl+Shift+O',click:()=>shell.openPath(root)},{type:'separator'},{role:'quit'}]},
    {role:'editMenu'},
    {label:'View',submenu:[{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]},
    {role:'windowMenu'}
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(menu))
  app.on('web-contents-created',(_event,contents)=>{if(contents.session===session.defaultSession)protect(contents)})
  createWindow()
  app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow()})
 }).catch(error=>{console.error('Neural Noteworks failed to start:',error.message);app.exit(1)})
 app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()})
}
