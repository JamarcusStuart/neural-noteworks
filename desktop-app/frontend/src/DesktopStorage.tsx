import {createContext,useContext,useEffect,useState,type ReactNode} from 'react'
import {HardDrive,Server,ShieldCheck,FolderOpen,RefreshCw,ArrowDownToLine,Check,AlertCircle,Settings} from 'lucide-react'
import './DesktopStorage.css'
type Status={mode:'local'|'server';server:string;redundant:boolean;root:string;signedIn:boolean;backup:{state:string;last:string|null;notes?:number;error:string};backups:{key:string;server:string;completedAt:string;notes:number;workspaces:number}[]}
const empty:Status={mode:'local',server:'',redundant:false,root:'',signedIn:false,backup:{state:'idle',last:null,error:''},backups:[]}
const Context=createContext<Status>(empty)
export const useDesktop=()=>useContext(Context)
async function desktop<T>(endpoint:string,data?:object):Promise<T>{
 const response=await fetch('/desktop/'+endpoint,data===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const result=await response.json()
 if(!response.ok)throw Error(result.error||'Desktop request failed.')
 return result
}
export function DesktopRoot({children}:{children:ReactNode}){
 const [status,set]=useState<Status|null>(null),[error,fail]=useState('')
 useEffect(()=>{let live=true;desktop<Status>('status').then(s=>{if(live)set(s)}).catch(e=>{if(live)fail(e.message)});return()=>{live=false}},[])
 if(!status)return <main className="backend-gate"><section className="backend-gate-card"><h1>Neural Noteworks</h1><p>{error||'Opening your library…'}</p>{error&&<button className="primary-button" onClick={()=>location.reload()}>Retry</button>}</section></main>
 return <Context.Provider value={status}>{children}</Context.Provider>
}
export default function DesktopStorage({prepare}:{prepare?:()=>Promise<boolean>}){
 const initial=useDesktop()
 const [status,set]=useState(initial),[mode,setMode]=useState(initial.mode),[server,setServer]=useState(initial.server),[redundant,setRedundant]=useState(initial.redundant)
 const [busy,working]=useState(false),[message,notify]=useState(''),[error,fail]=useState('')
 useEffect(()=>{let live=true;const load=()=>desktop<Status>('status').then(v=>{if(live)set(v)}).catch(()=>{});void load();const timer=window.setInterval(load,2500);return()=>{live=false;clearInterval(timer)}},[])
 const changed=mode!==status.mode||server.trim()!==status.server||redundant!==status.redundant
 const backup=status.backup
 async function save(){
   if(busy)return
   working(true);fail('');notify('')
   try{
     if((mode!==status.mode||server.trim()!==status.server)&&prepare&&!await prepare())throw Error('Finish saving your note or uploading media first.')
     const result=await desktop<{reload:boolean;status:Status}>('config',{mode,server,redundant})
     if(result.reload){location.reload();return}
     set(result.status);setServer(result.status.server);notify('Storage settings saved.')
   }catch(e){fail(e instanceof Error?e.message:'Could not save settings.')}
   finally{working(false)}
 }
 async function action(name:string,data:object={}){
   if(busy)return
   working(true);fail('');notify('')
   try{
     if(name==='restore'&&prepare&&!await prepare())throw Error('Finish saving your notes before importing.')
     const result=await desktop<{notes?:number;workspaces?:number}>(name,data)
     if(name==='restore'){notify('Restored '+result.notes+' notes into '+result.workspaces+' new local workspaces.');location.reload()}
     else if(name==='backup'){set(await desktop<Status>('status'));notify('Backup requested. Keep the app open while it finishes.')}
   }catch(e){fail(e instanceof Error?e.message:'Desktop operation failed.')}
   finally{working(false)}
 }
 return <div className="ds-settings">
   <div className="ds-heading"><div><h2>Storage &amp; sync</h2><p>Choose where your notes live.</p></div><span className="ds-current"><span/>{status.mode==='local'?'On this device':'Connected server'}</span></div>
   <div className="ds-choices" role="group" aria-label="Storage location">
     <button type="button" aria-pressed={mode==='local'} onClick={()=>setMode('local')} disabled={busy}><HardDrive size={21}/><span><strong>Local library</strong><small>Save title-named PDFs. Work offline without an account.</small></span>{mode==='local'&&<Check size={17}/>}</button>
     <button type="button" aria-pressed={mode==='server'} onClick={()=>setMode('server')} disabled={busy}><Server size={21}/><span><strong>Server library</strong><small>Use your existing Neural Noteworks account.</small></span>{mode==='server'&&<Check size={17}/>}</button>
   </div>
   {mode==='server'&&<div className="ds-panel">
     <label htmlFor="ds-server">Server address</label><input id="ds-server" type="url" placeholder="https://notes.example.org:1999" value={server} onChange={e=>setServer(e.target.value)} disabled={busy} spellCheck={false}/>
     <small>Use the HTTPS address you normally open in your browser.</small>
     <div className="ds-rule"/>
     <label className="ds-toggle"><ShieldCheck size={21}/><span><strong>Redundant notes</strong><small>Keep a second copy of your server notes, media and graph on this computer.</small></span><input type="checkbox" checked={redundant} onChange={e=>setRedundant(e.target.checked)} disabled={busy}/></label>
     {redundant&&<small>Server changes remain authoritative. A backup is not a live offline editing session.</small>}
   </div>}
   <div className="ds-panel ds-path"><FolderOpen size={20}/><div><strong>Documents / noteworking</strong><small title={status.root}>{status.root||'Your notes folder'}</small></div><button type="button" onClick={()=>void action('reveal')} disabled={busy}>Open folder</button></div>
   <div className="ds-actions"><small>Local and server libraries stay separate.</small><button className="primary-button" type="button" disabled={busy||!changed} onClick={()=>void save()}>{busy?'Working…':'Apply storage settings'}</button></div>
   {status.mode==='server'&&status.redundant&&<div className="ds-panel">
     <div className="ds-heading"><div><h3>Local backup</h3><small>{backup.state==='running'?'Backing up '+(backup.notes??0)+' notes…':backup.last?'Last complete '+new Date(backup.last).toLocaleString():'No complete backup this session'}</small></div><button type="button" disabled={busy||backup.state==='running'||!status.signedIn} onClick={()=>void action('backup')}><RefreshCw size={15}/> Back up now</button></div>
     {backup.error&&<p role="alert" className="ds-error">{backup.error}</p>}
     <small>Saved server notes are copied as PDFs immediately. Full backups include existing notes and their media.</small>
   </div>}
   {status.mode==='local'&&status.backups.length>0&&<section className="ds-panel"><h3>Restore server backup</h3><small>Create independent local copies. The server and its backup remain unchanged.</small>{status.backups.map(item=><div className="ds-backup-row" key={item.key}><div><strong>{item.server}</strong><small>{item.notes} notes · {item.workspaces} workspaces · {new Date(item.completedAt).toLocaleString()}</small></div><button disabled={busy} type="button" onClick={()=>{if(confirm('Copy this backup into new local workspaces? Existing local notes are kept.'))void action('restore',{key:item.key})}}><ArrowDownToLine size={15}/> Restore copy</button></div>)}</section>}
   {error&&<p role="alert" className="ds-error"><AlertCircle size={15}/>{error}</p>}
   {message&&<p role="status" className="ds-notice">{message}</p>}
 </div>
}
export function GateStorage({disabled=false}:{disabled?:boolean}){
 const [open,setOpen]=useState(false)
 const status=useDesktop()
 return <><button className="ds-gate-button" disabled={disabled} type="button" onClick={()=>setOpen(true)}><Settings size={15}/> {status.mode==='local'?'Local storage':'Server storage'} <span>·</span> Change</button>
 {open&&<div className="ds-overlay" onClick={()=>setOpen(false)}><section className="ds-modal" role="dialog" aria-label="Storage settings" onClick={e=>e.stopPropagation()}><button className="ds-modal-close" onClick={()=>setOpen(false)} type="button" aria-label="Close storage settings">×</button><DesktopStorage/></section></div>}</>
}
