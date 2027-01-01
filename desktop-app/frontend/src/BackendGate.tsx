import Calendar from './Calendar'
import {GateStorage,useDesktop,desktop as desktopRequest,ImportNotes} from './DesktopStorage'
import {defaults,normalizePreferences,applyPreferences,PreferenceContext} from './theme'
import {confirmWorkspaceDelete} from './workspaceDelete'
import { useEffect, useState, type FormEvent } from 'react'
import { LogIn, Plus, RefreshCw, Trash2, CalendarDays } from 'lucide-react'
import { normalizeNoteContent } from './noteContent'
import LegalReview, {type Receipt} from './LegalReview'
import type { NoteContent } from './noteContent'

type Workspace = {
  id: string
  name: string
}

type LoadedNote = {
  id: string
  name: string
  group: string
  folderId: string | null
  color: string
  content: NoteContent
}

type LoadedFolder = {
  id: string | null
  name: string
  color: string
}

type LoadedLink = {
  source: string
  target: string
}

type Props = {
  onWorkspaceLoaded: (
    nodes: LoadedNote[],
    folders: LoadedFolder[],
    links: LoadedLink[],
    workspaceName: string,
    workspaceId: string,
  ) => void
}

const folderColors = ['#83def4', '#8B7CFF', '#42D6C5', '#F0B86E', '#F28BB5']

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })

  const data: unknown = await response.json().catch(() => ({}))

  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data &&
      typeof data.error === 'string'
        ? data.error
        : `Request failed (${response.status})`
    throw new Error(message)
  }

  return data as T
}

export default function BackendGate({ onWorkspaceLoaded }: Props) {
  const desktop=useDesktop()
  const [status, setStatus] = useState<'checking' | 'signed-out' | 'workspaces' | 'unavailable'>('checking')
  const [remember,setRemember]=useState(desktop.canRemember)
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [workspaceName, setWorkspaceName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [calendar,setCalendar]=useState(false)
  const [calendarPrefs,setCalendarPrefs]=useState(defaults)

  const [pending,setPending]=useState<Receipt|null>(null)
  const reviewRequired=async (cancelled:()=>boolean=()=>false)=>{
    if(desktop.mode==='local')return false
    const response=await fetch('/api/legal',{cache:'no-store'})
    if(response.status===404)return false // Earlier servers did not have a policy endpoint.
    if(!response.ok)throw Error('Could not load server terms.')
    const receipt:Receipt=await response.json()
    if(cancelled()) return true
    if(receipt.acceptedAt) return false
    setPending(receipt)
    return true
  }

  const loadWorkspaces = async () => {
    const result = await apiRequest<{ workspaces: Workspace[] }>('/api/workspaces')
    setWorkspaces(result.workspaces)
    setStatus('workspaces')
    setError('')
  }

  useEffect(() => {
    let cancelled = false

    const checkSession = async () => {
      try {
        const result = await apiRequest<{ authenticated: boolean }>('/api/auth/me')
        if (!result.authenticated) {
          if (!cancelled) setStatus('signed-out')
          return
        }

        if(await reviewRequired(()=>cancelled)) return
        const workspaceResult = await apiRequest<{ workspaces: Workspace[] }>('/api/workspaces')
        if (!cancelled) {
          setWorkspaces(workspaceResult.workspaces)
          setStatus('workspaces')
        }
      } catch (cause) {
        if (!cancelled) {
          if (cause instanceof Error && cause.message === 'Authentication required') {
            setStatus('signed-out')
          } else {
            setError(cause instanceof Error ? cause.message : 'Could not contact the server.')
            setStatus('unavailable')
          }
        }
      }
    }

    void checkSession()
    return () => { cancelled = true }
  }, [])

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')

    const form=event.currentTarget
    const fields=new FormData(form)
    try {
      await desktopRequest('sign-in',{method:'password',email:String(fields.get('email')??'').trim(),password:String(fields.get('password')??''),remember})
      form.reset()
      if(await reviewRequired()) return
      await loadWorkspaces()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Login failed.')
    } finally {
      setBusy(false)
    }
  }

  const [pairCode,setPairCode]=useState('')
  async function signInOnServer(pair=false){
    if(busy)return
    setBusy(true);setError('')
    try{
      await desktopRequest('sign-in',pair?{method:'pair',code:pairCode.trim(),remember}:{method:'browser',remember})
      setPairCode('')
      if(await reviewRequired())return
      await loadWorkspaces()
    }catch(cause){setError(cause instanceof Error?cause.message:'Server sign-in failed.')}
    finally{setBusy(false)}
  }

  async function signOut(){
    if(busy)return
    setBusy(true);setError('')
    try{await apiRequest('/api/auth/logout',{method:'POST'});setWorkspaces([]);setStatus('signed-out')}
    catch(cause){setError(cause instanceof Error?cause.message:'Could not sign out.')}
    finally{setBusy(false)}
  }

  async function deleteWorkspace(workspace: Workspace) {
    if(busy||!confirmWorkspaceDelete(workspace.name))return
    setBusy(true);setError('')
    try{
      await apiRequest('/api/workspaces/'+encodeURIComponent(workspace.id),{method:'DELETE'})
      setWorkspaces(old=>old.filter(w=>w.id!==workspace.id))
    }catch(cause){setError(cause instanceof Error?cause.message:'Could not delete workspace.')}
    finally{setBusy(false)}
  }
  async function openCalendar(){
    if(busy)return
    setBusy(true);setError('')
    try{
      const result=await apiRequest<{preferences:unknown}>('/api/preferences')
      const prefs=normalizePreferences(result.preferences)
      setCalendarPrefs(prefs);applyPreferences(prefs)
      setCalendar(true)
    }catch(cause){setError(cause instanceof Error?cause.message:'Calendar unavailable.')}
    finally{setBusy(false)}
  }

  const handleCreateWorkspace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const name = workspaceName.trim()
    if (!name) return

    setBusy(true)
    setError('')

    try {
      const result = await apiRequest<{ workspace: Workspace }>('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify({ name }),
      })
      await openWorkspace(result.workspace)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create workspace.')
    } finally {
      setBusy(false)
    }
  }

  const openWorkspace = async (workspace: Workspace) => {
    setBusy(true)
    setError('')

    try {
      const [folderResult, noteResult, linkResult] = await Promise.all([
        apiRequest<{ folders: Array<{ id: string; name: string; color: string }> }>(
          `/api/workspaces/${encodeURIComponent(workspace.id)}/folders`,
        ),
        apiRequest<{ notes: Array<{
          id: string
          title: string
          folderId: string | null
          color: string
          content: unknown
        }> }>(`/api/workspaces/${encodeURIComponent(workspace.id)}/notes`),
        apiRequest<{ links: Array<{ source: string; target: string }> }>(
          `/api/workspaces/${encodeURIComponent(workspace.id)}/links`,
        ),
      ])

      const folderById = new Map(folderResult.folders.map(folder => [folder.id, folder]))
      const folders: LoadedFolder[] = folderResult.folders.map((folder, index) => ({
        id: folder.id,
        name: folder.name,
        color: folder.color || folderColors[index % folderColors.length],
      }))

      const unfiledName = 'Unfiled'
      const notes: LoadedNote[] = noteResult.notes.map(note => {
        const folder = note.folderId ? folderById.get(note.folderId) : undefined
        const group = folder?.name ?? unfiledName
        const folderColor = folder?.color ?? '#83def4'

        return {
          id: note.id,
          name: note.title,
          group,
          folderId: note.folderId,
          color: note.color || folderColor,
          content: normalizeNoteContent(note.content),
        }
      })

      if (notes.some(note => note.group === unfiledName) &&
          !folders.some(folder => folder.name === unfiledName)) {
        folders.push({ id: null, name: unfiledName, color: '#83def4' })
      }

      onWorkspaceLoaded(
        notes,
        folders,
        linkResult.links.map(link => ({ source: link.source, target: link.target })),
        workspace.name,
        workspace.id,
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load this workspace.')
    } finally {
      setBusy(false)
    }
  }

  if(calendar&&status==='workspaces')return <div className="calendar-standalone"><PreferenceContext.Provider value={calendarPrefs}><Calendar onBack={()=>setCalendar(false)}/></PreferenceContext.Provider></div>

  if(pending) return <><LegalReview receipt={pending} done={async()=>{await loadWorkspaces();setPending(null)}}/><div className="ds-review-storage"><GateStorage/></div></>
  return (
    <main className="backend-gate">
      <section className="backend-gate-card">
        <div className="nn-wordmark">
          <img className="nn-dark" src="/neural-noteworks-dark.svg" alt="Neural Noteworks" width="640" height="170" />
          <img className="nn-light" src="/neural-noteworks-light.svg" alt="Neural Noteworks" width="428" height="290" />
        </div>
        {status === 'checking' ? (
          <>
            <h1>Checking your session</h1>
            <p className="backend-gate-description">{desktop.mode==='local'?'Opening your local library.':'Connecting securely to your workspace.'}</p>
          </>
        ) : status === 'unavailable' ? (
          <>
            <h1>Server unavailable</h1>
            <p className="backend-gate-description">The app could not reach its backend.</p>
            {error && <p className="backend-gate-error" role="alert">{error}</p>}
            <button className="primary-button backend-gate-submit" onClick={() => window.location.reload()}>
              <RefreshCw size={16} /> Retry connection
            </button>
          </>
        ) : status === 'signed-out' ? (
          <>
            <h1>Welcome back</h1>
            <p className="backend-gate-description ds-server-address">{desktop.server}</p>
            <p className="backend-gate-description">Free · Admin invitation only · Ages 13+</p>
            <p className="backend-gate-description">
              <a style={{color:'var(--app-accent, currentColor)'}} href="/legal-v1.html#terms" target="_blank" rel="noopener noreferrer">Terms of Service</a>
              {' · '}
              <a style={{color:'var(--app-accent, currentColor)'}} href="/legal-v1.html#privacy" target="_blank" rel="noopener noreferrer">Privacy Notice</a>
            </p>
            <div className="backend-gate-form" style={{marginBottom:18}}>
              <a href={desktop.server+'/api/auth/desktop'} target="_blank" rel="noopener noreferrer" style={{color:'var(--app-accent, #62dcca)'}}>Connect in your browser · Google ↗</a>
              <small>Sign in there, then generate a one-time code for this computer.</small>
              <input aria-label="Desktop code" type="password" autoComplete="off" placeholder="Paste desktop code" value={pairCode} onChange={e=>setPairCode(e.target.value)} disabled={busy}/>
              <button type="button" className="primary-button backend-gate-submit" disabled={busy||pairCode.trim().length!==43} onClick={()=>void signInOnServer(true)}>Connect desktop</button>
            </div>
            <form onSubmit={handleLogin} className="backend-gate-form">
              <label className="field-label" htmlFor="backend-email">EMAIL</label>
              <input
                id="backend-email"
                name="email"
                type="email"
                autoComplete="username"
                required
                maxLength={254}
                disabled={busy}
              />
              <label className="field-label" htmlFor="backend-password">PASSWORD</label>
              <input
                id="backend-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={128}
                disabled={busy}
              />
              {desktop.canRemember?<label className="ds-remember"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)} disabled={busy}/> Remember this device</label>:<small className="ds-keyring-note">Sign-in is kept only while the app is open. Unlock your system keyring to remember sessions.</small>}
              {error && <p className="backend-gate-error" role="alert">{error}</p>}
              <button className="primary-button backend-gate-submit" type="submit" disabled={busy}>
                <LogIn size={16} /> {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
            {desktop.browserSignIn&&<button className="ds-secondary-signin" type="button" disabled={busy} onClick={()=>void signInOnServer()}>Legacy password window</button>}
          </>
        ) : (
          <>
            <h1>Select a workspace</h1>
            <p className="backend-gate-description">{desktop.mode==='local'?'Your notes are stored on this computer.':'Choose where you want to work.'}</p>
            {error && <p className="backend-gate-error" role="alert">{error}</p>}
            <button type="button" className="backend-workspace-option" disabled={busy} onClick={()=>void openCalendar()}><CalendarDays size={17}/> My calendar <span className="backend-workspace-arrow">→</span></button>
            <div className="backend-workspace-list">
              {workspaces.map(workspace => (
                <div className="nn-workspace-row" key={workspace.id}>
                <button
                  className="backend-workspace-option"
                  disabled={busy}
                  onClick={() => void openWorkspace(workspace)}
                >
                  <span className="workspace-avatar">N</span>
                  <span>{workspace.name}</span>
                  <span className="backend-workspace-arrow">→</span>
                </button>
                <button type="button" className="nn-workspace-delete" disabled={busy} title={`Delete ${workspace.name}`} aria-label={`Delete ${workspace.name}`} onClick={()=>void deleteWorkspace(workspace)}><Trash2 size={16}/></button>
                </div>
              ))}
              {workspaces.length === 0 && (
                <p className="backend-gate-description">No workspaces yet. Create your first one below.</p>
              )}
            </div>
            {desktop.mode==='server'&&<ImportNotes disabled={busy} onComplete={loadWorkspaces}/>}
            <form onSubmit={handleCreateWorkspace} className="backend-gate-form backend-create-workspace">
              <label className="field-label" htmlFor="backend-workspace-name">CREATE WORKSPACE</label>
              <input
                id="backend-workspace-name"
                value={workspaceName}
                onChange={event => setWorkspaceName(event.target.value)}
                placeholder="Workspace name"
                required
                maxLength={100}
              />
              <button className="primary-button backend-gate-submit" type="submit" disabled={busy}>
                <Plus size={16} /> {busy ? 'Please wait…' : 'Create workspace'}
              </button>
            </form>
          </>
        )}
        {status==='workspaces'&&desktop.mode==='server'&&<button type="button" className="ds-gate-button" disabled={busy} onClick={()=>void signOut()}>Sign out</button>}
        <GateStorage disabled={busy}/>
      </section>
    </main>
  )
}
