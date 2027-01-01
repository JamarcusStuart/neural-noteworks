import {useEffect,useState,type FormEvent} from 'react'
import {useDesktop} from './DesktopStorage'
type Profile={email:string;name:string;sessions:number}
export default function Personal(){
 const desktop=useDesktop()
 const [profile,set]=useState<Profile|null>(null)
 const [busy,wait]=useState(false),[message,notify]=useState('')
 const [action,choose]=useState('name')
 useEffect(()=>{
  const c=new AbortController()
  fetch('/api/personal',{cache:'no-store',signal:c.signal}).then(async r=>{
   if(!r.ok)throw Error()
   const data=await r.json()
   if(!c.signal.aborted)set(data)
  }).catch(()=>{if(!c.signal.aborted)notify('Could not load your account. Reopen Settings to retry.')})
  return ()=>c.abort()
 },[])
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(busy)return
  const form=e.currentTarget
  const fields=new FormData(form)
  if(action==='password'&&fields.get('value')!==fields.get('repeat')){notify('Passwords do not match.');return}
  fields.delete('repeat')
  wait(true);notify('')
  try{
   const r=await fetch('/api/personal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:action,...Object.fromEntries(fields)})})
   const data=await r.json()
   if(!r.ok)throw Error(data.error||'Could not save.')
   form.reset();set(data);choose('name')
   window.dispatchEvent(new CustomEvent('nn-profile-updated',{detail:data}))
   notify(action==='name'?'Display name saved.':'Done. Other sessions have been signed out.')
  }catch(err){notify(err instanceof Error?err.message:'Request failed.')}
  finally{wait(false)}
 }
 return <section className="personal-settings">
 <div className="settings-section-heading"><h2>Account</h2><p>{profile?desktop.mode==='local'?'Local profile · stored on this device':profile.email+' · '+profile.sessions+' active session(s)':'Account details'}</p></div>
 {profile&&<><div className="settings-segment">{Object.entries(desktop.mode==='local'?{name:'Display name'}:{name:'Display name',email:'Email',password:'Password',logoutOthers:'Sessions'}).map(([key,title])=><button key={key} disabled={busy} className={action===key?'selected':''} onClick={()=>{choose(key);notify('')}}>{title}</button>)}</div>
 <form key={JSON.stringify([action,profile])} className="settings-card" onSubmit={submit}>
 {action==='name'&&<label>Display name<input name="value" maxLength={80} defaultValue={profile.name} autoComplete="nickname"/></label>}
 {action==='email'&&<label>New sign-in email<input name="value" type="email" maxLength={254} autoComplete="email" required/><small>Double-check the spelling. The change takes effect immediately without email verification.</small></label>}
 {(action==='email'||action==='password')&&<label>Current password<input required type="password" name="current" autoComplete="current-password" maxLength={128}/></label>}
 {action==='password'&&<>{['value','repeat'].map((name,i)=><label key={name}>{i?'Confirm password':'New password · 12–128 characters'}<input name={name} type="password" required minLength={12} maxLength={128} autoComplete="new-password"/></label>)}</>}
 {action!=='name'&&<p>This browser will stay signed in. All other sessions will end.</p>}
 <div className="settings-segment"><button disabled={busy} className="selected">{busy?'Saving…':action==='logoutOthers'?'Sign out other sessions':'Save changes'}</button></div>
 </form></>}
 <p role="status">{message}</p></section>
}
