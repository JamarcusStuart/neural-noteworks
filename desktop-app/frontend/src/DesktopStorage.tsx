import {createContext,useContext,useEffect,useState,type ReactNode} from 'react'
import {HardDrive,Server,ShieldCheck,FolderOpen,RefreshCw,ArrowDownToLine,Check,AlertCircle,Settings} from 'lucide-react'
import './DesktopStorage.css'
type ImportResult={state:'running'|'complete'|'partial';completed:number;total:number;error:string;workspaces:{name:string;id:string|null}[]}
type ImportList={account:string;email:string;server:string;workspaces:{id:string;name:string;notes:{id:string;title:string;folder:string|null}[]}[]}
type Status={mode:'local'|'server';server:string;redundant:boolean;root:string;signedIn:boolean;canRemember:boolean;browserSignIn:boolean;importing:boolean;importStatus:ImportResult|null;backup:{state:string;last:string|null;notes?:number;error:string};backups:{key:string;server:string;completedAt:string;notes:number;workspaces:number}[]}
const empty:Status={mode:'local',server:'',redundant:false,root:'',signedIn:false,canRemember:false,browserSignIn:false,importing:false,importStatus:null,backup:{state:'idle',last:null,error:''},backups:[]}
const Context=createContext<Status>(empty)
export const useDesktop=()=>useContext(Context)
export async function desktop<T>(endpoint:string,data?:object):Promise<T>{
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

// Server destination is resolved from the verified session, not the local profile.
export function ImportNotes({disabled,onComplete}:{disabled?:boolean;onComplete:()=>Promise<void>}){
 const [open,setOpen]=useState(false),[list,setList]=useState<ImportList|null>(null),[selected,setSelected]=useState<Set<string>>(new Set())
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<ImportResult|null>(null)
 const [confirmed,setConfirmed]=useState(false)
 async function show(){
   setOpen(true);setList(null);setSelected(new Set());setConfirmed(false);setError('');setResult(null)
   try{setList(await desktop<ImportList>('import-list'))}catch(e){setError(e instanceof Error?e.message:'Could not read local notes.')}
 }
 useEffect(()=>{
   if(!busy)return
   const timer=setInterval(()=>{void desktop<Status>('status').then(s=>{if(s.importStatus)setResult(s.importStatus)}).catch(()=>{})},600)
   return()=>clearInterval(timer)
 },[busy])
 function toggle(ids:string[],checked:boolean){
   setConfirmed(false)
   setSelected(prev=>{const next=new Set(prev);for(const id of ids){if(checked)next.add(id);else next.delete(id)}return next})
 }
 async function copy(){
   if(!list||busy||!confirmed||!selected.size||selected.size>100)return
   setBusy(true);setError('');setResult(null)
   try{setResult(await desktop<ImportResult>('import-notes',{account:list.account,server:list.server,notes:[...selected]}))}
   catch(e){setError(e instanceof Error?e.message:'Import could not start.')}
   finally{setBusy(false)}
 }
 async function close(){
   if(busy)return
   setOpen(false)
   if(result&&result.state!=='running')await onComplete().catch(()=>{})
 }
 return <>
 <button className="backend-workspace-option ds-import-button" disabled={disabled} type="button" onClick={()=>void show()}><ArrowDownToLine size={16}/> Import local notes <span className="backend-workspace-arrow">→</span></button>
 {open&&<div className="ds-overlay" onClick={()=>void close()}><section className="ds-modal ds-import-modal" role="dialog" aria-modal="true" aria-label="Import local notes" onClick={e=>e.stopPropagation()}>
   <button className="ds-modal-close" type="button" disabled={busy} onClick={()=>void close()} aria-label="Close import">×</button>
   <div className="ds-settings"><div className="ds-heading"><div><h2>Bring your notes</h2><p>Copy selected notes into new server workspaces. Your local PDFs stay unchanged.</p></div></div>
   {list&&<div className="ds-panel"><strong>Destination</strong><small className="ds-server-address">{list.server}</small><small>{list.email||'Signed-in account'}</small></div>}
   {list&&!result&&<div className="ds-import-list">
   {list.workspaces.filter(w=>w.notes.length>0).map(w=><section key={w.id}>
   <label className="ds-import-workspace"><input type="checkbox" disabled={busy} checked={w.notes.every(n=>selected.has(n.id))} ref={el=>{if(el)el.indeterminate=w.notes.some(n=>selected.has(n.id))&&!w.notes.every(n=>selected.has(n.id))}} onChange={e=>toggle(w.notes.map(n=>n.id),e.target.checked)}/><strong>{w.name}</strong><small>{w.notes.length}</small></label>
   {w.notes.map(n=><label key={n.id} className="ds-import-note"><input type="checkbox" disabled={busy} checked={selected.has(n.id)} onChange={e=>toggle([n.id],e.target.checked)}/><span>{n.title}{n.folder&&<small>{n.folder}</small>}</span></label>)}
   </section>)}
   {!list.workspaces.some(w=>w.notes.length)&&<p>No local notes to import.</p>}
   </div>}
   {list&&!result&&<><small>{selected.size} selected · maximum 100 per import. Images, videos, folders and links between selected notes are included. Edits after importing occur on the server.</small>
   <label className="ds-remember"><input type="checkbox" checked={confirmed} disabled={busy||!selected.size} onChange={e=>setConfirmed(e.target.checked)}/> I want to upload these selected notes and their media to this account.</label>
   <button className="primary-button" type="button" disabled={busy||!confirmed||!selected.size||selected.size>100} onClick={()=>void copy()}>{busy?'Preparing…':`Import ${selected.size} notes`}</button></>}
   {!list&&!error&&<small>Reading local library…</small>}
   {result&&<div className="ds-panel"><strong>{result.state==='running'?'Importing…':result.state==='complete'?'Import complete':'Import interrupted'}</strong><progress value={result.completed} max={result.total}/><small>{result.completed} of {result.total} notes copied</small>{result.workspaces.map(w=><small key={w.name}>{w.name}</small>)}{result.error&&<p className="ds-error">{result.error} Your local originals are safe. Check imported workspaces before starting another import.</p>}</div>}
   {error&&<p role="alert" className="ds-error">{error}</p>}
   {result&&!busy&&<button type="button" className="primary-button" onClick={()=>void close()}>Return to workspaces</button>}
   </div>
 </section></div>}
 </>
}
