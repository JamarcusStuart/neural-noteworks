// Legacy sign-in on the real server website, in a fresh isolated session.
// Google OAuth must instead use an external-browser authorization flow; this
// window deliberately cannot navigate away from the configured server.
import {BrowserWindow,session} from 'electron'
import {uuid,ApiError} from './storage.mjs'
export function browserSignIn(origin,parent){
  const isolated=session.fromPartition('noteworks-login-'+uuid(),{cache:false})
  isolated.setPermissionRequestHandler((_wc,_permission,reply)=>reply(false))
  isolated.setPermissionCheckHandler(()=>false)
  const allowed=raw=>{try{return new URL(raw).origin===origin}catch{return false}}
  isolated.webRequest.onBeforeRequest((details,reply)=>reply({cancel:!allowed(details.url)&&!['data:','blob:','about:'].includes(new URL(details.url).protocol)}))
  const child=new BrowserWindow({width:820,height:790,minWidth:620,minHeight:540,parent,modal:true,autoHideMenuBar:true,
    title:'Sign in to '+origin,webPreferences:{session:isolated,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}})
  const wc=child.webContents
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',(e,url)=>{if(!allowed(url))e.preventDefault()})
  wc.on('will-redirect',(e,url)=>{if(!allowed(url))e.preventDefault()})
  wc.on('will-attach-webview',e=>e.preventDefault())
  child.on('page-title-updated',e=>e.preventDefault())
  return new Promise((resolve,reject)=>{
    let done=false,checking=false
    const finish=(error,value)=>{
      if(done)return
      done=true;clearInterval(poll);clearTimeout(timeout)
      isolated.cookies.removeListener('changed',changed)
      if(!child.isDestroyed())child.destroy()
      void isolated.clearStorageData().catch(()=>{})
      if(error)reject(error);else resolve(value)
    }
    async function check(){
      if(done||checking)return
      checking=true
      try{
        const cookies=await isolated.cookies.get({url:origin+'/',name:'neural_session'})
        const valid=cookies.find(c=>c.httpOnly&&c.secure&&c.path==='/'&&c.hostOnly&&/^[0-9a-f]{64}$/.test(c.value))
        if(valid)finish(null,valid.value)
      }catch{/* retry until closed */}
      finally{checking=false}
    }
    const changed=(_event,cookie,_cause,removed)=>{if(!removed&&cookie.name==='neural_session')void check()}
    const poll=setInterval(check,500)
    const timeout=setTimeout(()=>finish(new ApiError(408,'Sign-in window timed out. Please try again.')),5*60*1000)
    child.on('closed',()=>finish(new ApiError(409,'Server sign-in was cancelled.')))
    isolated.cookies.on('changed',changed)
    child.loadURL(origin+'/').catch(()=>finish(new ApiError(502,'Could not load the server sign-in page.')))
  })
}
