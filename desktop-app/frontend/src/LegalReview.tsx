import {useEffect,useState} from 'react'
import './LegalReview.css'

export type Receipt = {account:string; version:string; acceptedAt:string|null}
type Props = {receipt:Receipt; done:()=>Promise<void>}

export default function LegalReview({receipt,done}:Props) {
  const [age,setAge]=useState(false)
  const [agree,setAgree]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [page,setPage]=useState('')
  const current=receipt.version==='v1'
  useEffect(()=>{
    const controller=new AbortController()
    if(current) void fetch('/legal-v1.html',{cache:'no-store',signal:controller.signal})
      .then(async response=>{
        if(!response.ok) throw new Error()
        const html=await response.text()
        if(!html.includes('id="terms"') || !html.includes('id="privacy"')) throw new Error()
        setPage(html)
      }).catch(()=>{if(!controller.signal.aborted)setError('Could not load the policies. Please refresh to retry.')})
    return ()=>controller.abort()
  },[current])

  async function submit(accept:boolean) {
    if(busy || (accept && !(age && agree && page && current))) return
    setBusy(true)
    setError('')
    try {
      const r=await fetch(accept?'/api/legal':'/api/auth/logout', {
        method:'POST',credentials:'include',
        ...(accept?{headers:{'Content-Type':'application/json'},
          body:JSON.stringify({version:receipt.version,account:receipt.account,age,agree})}:{})
      })
      if(!r.ok) throw new Error()
      if(!accept){ window.location.reload(); return }
      const result:Receipt=await r.json()
      if(!result.acceptedAt || result.account!==receipt.account) throw new Error()
      await done()
    } catch {
      setError('Could not finish. Refresh to check your account and try again.')
    } finally {setBusy(false)}
  }

  return <main className="backend-gate nn-review">
    <section className="backend-gate-card" aria-labelledby="review-title">
      <div className="nn-review-brand"><img alt="" src="/neural-noteworks-icon.svg" width="26" height="26"/>Neural Noteworks</div>
      <h1 id="review-title">Before you continue</h1>
      <p className="backend-gate-description">Free · By invitation · Ages 13 and up</p>
      {!current ? <p role="alert">The terms have changed. Refresh to get the latest version.</p> :
        page ? <>
          <iframe title="Terms of Service and Privacy Notice" sandbox="" srcDoc={page}/>
          <a href="/legal-v1.html" target="_blank" rel="noopener noreferrer">Open full terms and privacy notice ↗</a>
          <label><input type="checkbox" disabled={busy} checked={age} onChange={e=>setAge(e.target.checked)}/>I confirm I’m at least 13 years old.</label>
          <label><input type="checkbox" disabled={busy} checked={agree} onChange={e=>setAgree(e.target.checked)}/>I agree to the Terms of Service and acknowledge the Privacy Notice.</label>
        </> : !error && <p role="status">Loading policies…</p>}
      {error && <p className="backend-gate-error" role="alert">{error}</p>}
      <div className="nn-review-actions">
        <button disabled={busy} onClick={()=>void submit(false)}>Sign out</button>
        <button className="primary-button" disabled={!age||!agree||busy||!page||!current} onClick={()=>void submit(true)}>Agree and continue</button>
      </div>
    </section>
  </main>
}
