import { useEffect, useState, type FormEvent } from 'react'
import { LogIn, Plus, RefreshCw } from 'lucide-react'
import { normalizeNoteContent } from './noteContent'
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
  const [status, setStatus] = useState<'checking' | 'signed-out' | 'workspaces' | 'unavailable'>('checking')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [workspaceName, setWorkspaceName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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

    try {
      await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      setPassword('')
      await loadWorkspaces()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Login failed.')
    } finally {
      setBusy(false)
    }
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
            <p className="backend-gate-description">Connecting securely to your workspace.</p>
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
            <p className="backend-gate-description">Sign in to access your notes and knowledge graph.</p>
            <form onSubmit={handleLogin} className="backend-gate-form">
              <label className="field-label" htmlFor="backend-email">EMAIL</label>
              <input
                id="backend-email"
                type="email"
                autoComplete="username"
                required
                maxLength={254}
                value={email}
                onChange={event => setEmail(event.target.value)}
              />
              <label className="field-label" htmlFor="backend-password">PASSWORD</label>
              <input
                id="backend-password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={128}
                value={password}
                onChange={event => setPassword(event.target.value)}
              />
              {error && <p className="backend-gate-error" role="alert">{error}</p>}
              <button className="primary-button backend-gate-submit" type="submit" disabled={busy}>
                <LogIn size={16} /> {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </>
        ) : (
          <>
            <h1>Select a workspace</h1>
            <p className="backend-gate-description">Choose where you want to work.</p>
            {error && <p className="backend-gate-error" role="alert">{error}</p>}
            <div className="backend-workspace-list">
              {workspaces.map(workspace => (
                <button
                  className="backend-workspace-option"
                  key={workspace.id}
                  disabled={busy}
                  onClick={() => void openWorkspace(workspace)}
                >
                  <span className="workspace-avatar">N</span>
                  <span>{workspace.name}</span>
                  <span className="backend-workspace-arrow">→</span>
                </button>
              ))}
              {workspaces.length === 0 && (
                <p className="backend-gate-description">No workspaces yet. Create your first one below.</p>
              )}
            </div>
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
      </section>
    </main>
  )
}
