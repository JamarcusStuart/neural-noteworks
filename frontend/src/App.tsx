import Sparks from './Sparks'
import {Gamepad2} from 'lucide-react'
import {useProfile} from './Profile'
import { NoteSaves } from './noteSaves'
import AccountMenu, { type AccountIdentity } from './AccountMenu'
import WorkspacePicker, { type WorkspaceSummary } from './WorkspacePicker'
import { hasActiveMediaUploads } from './useMediaUpload'
import { useEffect, useMemo, useRef, useState } from 'react'
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from 'react-force-graph-2d'
import {
  Search, Plus, FileText, Layers, Settings,
  ChevronDown, ChevronRight, Folder, Sparkles, PanelRightClose, X, Command,
  Share2, BookOpen, MoreHorizontal, FolderOpen, CalendarDays, Trash2
} from 'lucide-react'
import './App.css'
import Atlas from './Atlas'
import {useLayoutMemory} from './useLayoutMemory'
import {DragStability} from './dragStability'
import Organizer from './Organizer'
import CollectionMenu from './CollectionMenu'
import {dragNotes,addMembers,saveGroups,type Group,type OrganizerData} from './collectionMembership'
import Calendar from './Calendar'
import SettingsPage from './Settings'
import RichTextEditor, { RichTextViewer } from './RichTextEditor'
import BackendGate from './BackendGate'
import { defaults, applyPreferences, normalizePreferences, PreferenceContext } from './theme'
import { emptyNoteContent, normalizeNoteContent, type NoteContent } from './noteContent'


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

type NoteNode = {
  id: string
  name: string
  group: string
  folderId: string | null
  content: NoteContent
  color: string
  x?: number
  y?: number
  fx?: number
  fy?: number
}

type NoteFolder = {
  id: string | null
  name: string
  color: string
}

const initialFolders: NoteFolder[] = [
  { id: null, name: 'Technology', color: '#8B7CFF' },
  { id: null, name: 'Science', color: '#42D6C5' },
  { id: null, name: 'Ideas', color: '#F0B86E' },
  { id: null, name: 'Philosophy', color: '#F28BB5' },
]

type NoteLink = {
  source: string | { id: string }
  target: string | { id: string }
}

type PulseLink = LinkObject<NoteNode, NoteLink> & {
  __photons?: Array<{ __progressRatio?: number; __singleHop?: boolean }>
}

type PulseState = {
  lastProgress: number
  completedTrips: number
  nextDoubleAt: number
  pendingFrames: number
}

const initialNodes: NoteNode[] = [
  { id: '1', name: 'Artificial Intelligence', group: 'Technology', folderId: null, color: '#8B7CFF', content: normalizeNoteContent('The study and development of intelligent machines and software.') },
  { id: '2', name: 'Neural Networks', group: 'Technology', folderId: null, color: '#A78BFA', content: normalizeNoteContent('Computing systems inspired by the biological neural networks that make up animal brains.') },
  { id: '3', name: 'Machine Learning', group: 'Technology', folderId: null, color: '#8B7CFF', content: normalizeNoteContent('A field of artificial intelligence focused on systems that learn from data.') },
  { id: '4', name: 'Human Brain', group: 'Science', folderId: null, color: '#42D6C5', content: normalizeNoteContent('The central organ of the human nervous system.') },
  { id: '5', name: 'Synapses', group: 'Science', folderId: null, color: '#42D6C5', content: normalizeNoteContent('The junctions through which neurons communicate.') },
  { id: '6', name: 'Deep Learning', group: 'Technology', folderId: null, color: '#8B7CFF', content: normalizeNoteContent('Machine learning using multiple layers of neural networks.') },
  { id: '7', name: 'Knowledge Graphs', group: 'Ideas', folderId: null, color: '#F0B86E', content: normalizeNoteContent('A structured representation of entities and the relationships between them.') },
  { id: '8', name: 'Creativity', group: 'Ideas', folderId: null, color: '#F0B86E', content: normalizeNoteContent('The ability to generate original ideas and connections.') },
  { id: '9', name: 'Data Science', group: 'Technology', folderId: null, color: '#8B7CFF', content: normalizeNoteContent('Extracting insights from data using scientific methods and computation.') },
  { id: '10', name: 'Memory', group: 'Science', folderId: null, color: '#42D6C5', content: normalizeNoteContent('The ability to encode, store, and retrieve information.') },
  { id: '11', name: 'Consciousness', group: 'Philosophy', folderId: null, color: '#F28BB5', content: normalizeNoteContent('The state of being aware of internal and external existence.') },
  { id: '12', name: 'Ideas', group: 'Ideas', folderId: null, color: '#F0B86E', content: normalizeNoteContent('Mental concepts and thoughts that can be connected and developed.') },
  { id: '13', name: 'Algorithms', group: 'Technology', folderId: null, color: '#8B7CFF', content: normalizeNoteContent('Step-by-step procedures for solving computational problems.') },
  { id: '14', name: 'Neuroplasticity', group: 'Science', folderId: null, color: '#42D6C5', content: normalizeNoteContent('The brain’s ability to reorganize its connections and adapt.') },
]

const initialLinks: NoteLink[] = [
  { source: '1', target: '2' }, { source: '1', target: '3' },
  { source: '2', target: '4' }, { source: '2', target: '5' },
  { source: '2', target: '6' }, { source: '3', target: '6' },
  { source: '3', target: '9' }, { source: '4', target: '5' },
  { source: '4', target: '10' }, { source: '4', target: '14' },
  { source: '5', target: '10' }, { source: '6', target: '13' },
  { source: '7', target: '1' }, { source: '7', target: '12' },
  { source: '8', target: '12' }, { source: '8', target: '11' },
  { source: '9', target: '13' }, { source: '10', target: '11' },
  { source: '11', target: '4' }, { source: '12', target: '1' },
  { source: '13', target: '2' }, { source: '14', target: '5' },
]

type WorkspaceData = {
  openId?: string
  id: string
  name: string
  nodes: NoteNode[]
  folders: NoteFolder[]
  links: NoteLink[]
}

async function listWorkspaces(signal: AbortSignal): Promise<WorkspaceSummary[]> {
  const result = await apiRequest<{workspaces: WorkspaceSummary[]}>('/api/workspaces', {signal})
  return result.workspaces
}

async function loadWorkspaceData(workspace: WorkspaceSummary): Promise<WorkspaceData> {
  const base = `/api/workspaces/${encodeURIComponent(workspace.id)}`
  const [folderResult, noteResult, linkResult] = await Promise.all([
    apiRequest<{ folders: Array<{ id: string; name: string; color: string }> }>(base + '/folders'),
    apiRequest<{ notes: Array<{ id: string; title: string; folderId: string | null; color: string; content: unknown }> }>(base + '/notes'),
    apiRequest<{ links: Array<{ source: string; target: string }> }>(base + '/links'),
  ])
  const colors = ['#83def4', '#8B7CFF', '#42D6C5', '#F0B86E', '#F28BB5']
  const folderById = new Map(folderResult.folders.map(folder => [folder.id, folder]))
  const folders: NoteFolder[] = folderResult.folders.map((folder, index) => ({
    id: folder.id, name: folder.name, color: folder.color || colors[index % colors.length],
  }))
  const nodes: NoteNode[] = noteResult.notes.map(note => {
    const folder = note.folderId ? folderById.get(note.folderId) : undefined
    return {
      id: note.id, name: note.title, group: folder?.name ?? 'Unfiled',
      folderId: note.folderId, color: note.color || folder?.color || '#83def4',
      content: normalizeNoteContent(note.content),
    }
  })
  return { ...workspace, nodes, folders, links: linkResult.links.map(link => ({source: link.source, target: link.target})) }
}

function App() {
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null)
  const [sessionGeneration, setSessionGeneration] = useState(0)
  return <WorkspaceSession key={`${sessionGeneration}:${workspace?.id ?? 'initial'}`} initialWorkspace={workspace}
    onSwitch={setWorkspace} onSignedOut={() => { setWorkspace(null); setSessionGeneration(value => value + 1) }} />
}

function WorkspaceSession({ initialWorkspace, onSwitch, onSignedOut }: {
  initialWorkspace: WorkspaceData | null
  onSwitch: (workspace: WorkspaceData) => void
  onSignedOut: () => void
}) {
  useEffect(() => {
    applyPreferences(defaults)
  }, [])

  const [nodes, setNodes] = useState<NoteNode[]>(() => {
    if (initialWorkspace) return initialWorkspace.nodes
    try {
      const saved = localStorage.getItem('neural-noteworking-data')
      if (saved) {
        const data = JSON.parse(saved)
        if (Array.isArray(data.nodes)) {
          return data.nodes.map((node: Record<string, unknown>) => ({
            ...node,
            content: normalizeNoteContent(node.content),
          }))
        }
      }
    } catch (error) {
      console.error('Could not load saved notes:', error)
    }
    return initialNodes
  })

  const [links, setLinks] = useState<NoteLink[]>(() => {
    if (initialWorkspace) return initialWorkspace.links
    try {
      const saved = localStorage.getItem('neural-noteworking-data')
      if (saved) {
        const data = JSON.parse(saved)
        if (Array.isArray(data.links)) return data.links
      }
    } catch (error) {
      console.error('Could not load saved connections:', error)
    }
    return initialLinks
  })
  const [folders, setFolders] = useState<NoteFolder[]>(() => {
    if (initialWorkspace) return initialWorkspace.folders
    try {
      const saved = localStorage.getItem('neural-noteworking-data')
      if (saved) {
        const data = JSON.parse(saved)
        if (Array.isArray(data.folders)) return data.folders
      }
    } catch (error) {
      console.error('Could not load folders:', error)
    }
    return initialFolders
  })

  const [selectedId, setSelectedId] = useState(initialWorkspace ? initialWorkspace.openId ?? initialWorkspace.nodes[0]?.id ?? '' : '2')
  const [backendReady, setBackendReady] = useState(!!initialWorkspace)
  const [workspaceName, setWorkspaceName] = useState(initialWorkspace?.name ?? '')
  const [workspaceId, setWorkspaceId] = useState(initialWorkspace?.id ?? '')
  const workspaceTrigger = useRef<HTMLButtonElement>(null)
  const profile=useProfile(backendReady)
  const [accountIdentity, setAccountIdentity] = useState<AccountIdentity>({ email: null, name: null, authenticated: null })
  useEffect(()=>{
    const listener=(event:Event)=>{
      const {name,email}=(event as CustomEvent<{name:string,email:string}>).detail
      setAccountIdentity({name,email,authenticated:true})
    }
    window.addEventListener('nn-profile-updated',listener)
    return ()=>window.removeEventListener('nn-profile-updated',listener)
  },[])

  const [transitionMessage, setTransitionMessage] = useState('Saving changes and opening workspace…')
  useEffect(() => {
    if (!backendReady) return
    const controller = new AbortController()
    void apiRequest<{
      authenticated?: boolean
      user?: { email?: unknown; name?: unknown; displayName?: unknown } | null
      email?: unknown
      name?: unknown
    }>('/api/personal', {signal: controller.signal}).then(result => {
      if (controller.signal.aborted) return
      const email = result.user?.email ?? result.email
      const name = result.user?.displayName ?? result.user?.name ?? result.name
      const signedIn = typeof email === "string"
      setAccountIdentity({
        email: signedIn && typeof email === 'string' && email.trim() ? email : null,
        name: signedIn && typeof name === 'string' && name.trim() ? name : null,
        authenticated: typeof result.authenticated === 'boolean' ? result.authenticated : null,
      })
    }).catch(() => {
      // Identity display is optional; the authenticated workspace can continue to work.
      if (!controller.signal.aborted) setAccountIdentity({ email: null, name: null, authenticated: null })
    })
    return () => controller.abort()
  }, [backendReady])
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false)
  const [workspaceSwitchError, setWorkspaceSwitchError] = useState('')
  const switchingRef = useRef(false)
  const workspaceOperations = useRef(0)

  const trackOperation = <Args extends unknown[],>(operation: (...args: Args) => Promise<void>) =>
    async (...args: Args) => {
      if (switchingRef.current) return
      workspaceOperations.current++
      try {
        await operation(...args)
      } finally {
        workspaceOperations.current--
      }
    }
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const [saveError, setSaveError] = useState('')
  const [noteStates, setNoteStates] = useState<Record<string, {status:string; message:string}>>({})
  const [saves] = useState(() => new NoteSaves((id, state) => {
    setNoteStates(prev => {
      const next = { ...prev }
      if (state.status === 'saved') delete next[id]
      else next[id] = state
      return next
    })
  }))
  const noteState = noteStates[selectedId]
  useEffect(() => {
    const hide = () => { if (document.hidden) saves.flushAll() }
    const leave = (event: BeforeUnloadEvent) => {
      if (saves.dirty) {
        saves.flushAll()
        event.preventDefault()
        event.returnValue = true
      }
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('beforeunload', leave)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('beforeunload', leave)
    }
  }, [saves])
  const lastNodeClick = useRef<{ id: string; time: number } | null>(null)
  const [search, setSearch] = useState('')
  const [searchTarget, setSearchTarget] = useState<{ type: 'folder' | 'note'; value: string } | null>(null)
  const [showSearchResults, setShowSearchResults] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newNoteFolder, setNewNoteFolder] = useState('')
  const [showCreateFolder, setShowCreateFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [newFolderColor, setNewFolderColor] = useState('#83def4')
  const [editingFolder, setEditingFolder] = useState<NoteFolder | null>(null)
  const [editFolderName, setEditFolderName] = useState('')
  const [editFolderColor, setEditFolderColor] = useState('#83def4')
  const [editFolderError, setEditFolderError] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [createInCollection,setCreateInCollection]=useState<Group>()
  const [creatingNote,setCreatingNote]=useState(false)
  const creatingNoteRef=useRef(false)
  const closeCreateNote=()=>{if(!creatingNoteRef.current){setShowCreate(false);setCreateInCollection(undefined)}}
  const [showConnect, setShowConnect] = useState(false)
  const [connectionMode, setConnectionMode] = useState<'connect' | 'disconnect'>('connect')
  const [connectionSearch, setConnectionSearch] = useState('')
  const [showInspector, setShowInspector] = useState(true)
  const [activeView, setActiveView] = useState(initialWorkspace?.openId?'Note':'Graph')
  const [prefs, setPrefs] = useState(defaults)
  useEffect(() => {
    if (prefs.theme !== 'System') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const refresh = () => applyPreferences(prefs)
    media.addEventListener('change', refresh)
    return () => media.removeEventListener('change', refresh)
  }, [prefs])
  const [prefsReady, setPrefsReady] = useState(false)
  const [prefsFailed, setPrefsFailed] = useState(false)
  const [attempt, retryPrefs] = useState(0)
  useEffect(() => {
    if (!backendReady) return
    const controller = new AbortController()
    setPrefsFailed(false)
    void apiRequest<{preferences:unknown}>('/api/preferences',{signal:controller.signal,cache:'no-store'}).then(result=>{
      if(controller.signal.aborted)return
      const next=normalizePreferences(result.preferences)
      setPrefs(next)
      applyPreferences(next)
      setPrefsReady(true)
      if(!initialWorkspace?.openId && !attempt) setActiveView(old=>old==='Graph'?next.startup:old)
    }).catch(()=>{if(!controller.signal.aborted)setPrefsFailed(true)})
    return ()=>controller.abort()
  },[backendReady,attempt,initialWorkspace])

  useEffect(() => () => { if (selectedId) void saves.flush(selectedId) }, [selectedId, activeView, saves])
  const [expandedGroups, setExpandedGroups] = useState<string[]>(initialWorkspace ? initialWorkspace.folders.map(folder => folder.name) : ['Technology', 'Science', 'Ideas', 'Philosophy'])
  const [graphSize, setGraphSize] = useState({ width: 700, height: 600 })
  const graphContainer = useRef<HTMLDivElement>(null)
  const graphRef = useRef<ForceGraphMethods<NodeObject<NoteNode>, LinkObject<NoteNode, NoteLink>> | undefined>(undefined)
  const pulseStates = useRef(new Map<string, PulseState>())
  const dragStability=useRef(new DragStability())

  useEffect(() => {
    if (activeView !== 'Graph') {
      graphRef.current?.pauseAnimation()
      return
    }
    const element = graphContainer.current
    if (!element) return
    graphRef.current?.resumeAnimation()

    const observer = new ResizeObserver(([entry]) => {
      setGraphSize({
        width: Math.max(100, entry.contentRect.width),
        height: Math.max(100, entry.contentRect.height),
      })
    })

    observer.observe(element)
    return () => observer.disconnect()
  }, [activeView, backendReady])

  const selectedNode = nodes.find(node => node.id === selectedId)
  const freshNote = useRef('')
  const studyId = backendReady && activeView==='Note' ? selectedNode?.id : undefined
  useEffect(()=>{
    if(!workspaceId || !studyId)return
    const fresh=freshNote.current===studyId
    freshNote.current=''
    void apiRequest('/api/sparks',{
      method:'POST',body:JSON.stringify(fresh?{kind:'sync'}:{kind:'open',id:studyId})
    }).catch(()=>{ /* Optional game failures must never interrupt editing. */ })
  },[workspaceId,studyId])


  const searchTerm = search.trim().toLowerCase()
  const folderMatches = searchTerm
    ? folders
        .filter(folder => folder.id !== null && folder.name.toLowerCase().includes(searchTerm))
        .sort((a, b) => Number(b.name.toLowerCase().startsWith(searchTerm)) - Number(a.name.toLowerCase().startsWith(searchTerm)))
    : []
  const noteMatches = searchTerm
    ? nodes
        .filter(node => node.name.toLowerCase().includes(searchTerm))
        .sort((a, b) => Number(b.name.toLowerCase().startsWith(searchTerm)) - Number(a.name.toLowerCase().startsWith(searchTerm)))
    : []

  const nodeStructureKey = nodes
    .map(node => `${node.id}:${node.name}:${node.group}:${node.folderId}:${node.color}`)
    .join('|')

  const graphNodes = useMemo(() => {
    const degrees = new Map(nodes.map(node => [node.id, 0]))

    links.forEach(link => {
      const sourceId = typeof link.source === 'object' ? link.source.id : link.source
      const targetId = typeof link.target === 'object' ? link.target.id : link.target

      degrees.set(sourceId, (degrees.get(sourceId) ?? 0) + 1)
      degrees.set(targetId, (degrees.get(targetId) ?? 0) + 1)
    })

    return nodes.map(node => ({
      ...node,
      degree: degrees.get(node.id) ?? 0,
    }))
  }, [nodeStructureKey, links])

  const memory=useLayoutMemory(backendReady?workspaceId:"",graphNodes)
  const graphLinks = useMemo(() => links.map(link => ({
    source: typeof link.source === 'object' ? link.source.id : link.source,
    target: typeof link.target === 'object' ? link.target.id : link.target,
  })), [links, graphNodes])

  const graphData = useMemo(() => ({
    nodes: graphNodes,
    links: graphLinks,
  }), [graphNodes, graphLinks])

  useEffect(()=>()=>dragStability.current.reset(),[graphData,activeView])

  const persistGraphPositions = () => {
    const positions = new Map<string, { x: number; y: number }>()

    graphNodes.forEach(positioned => {
      if (
        typeof positioned.x !== 'number' ||
        typeof positioned.y !== 'number'
      ) return

      positions.set(positioned.id, {
        x: positioned.x,
        y: positioned.y,
      })
    })

    setNodes(current => {
      let changed = false

      const updated = current.map(node => {
        const position = positions.get(node.id)
        if (!position) return node

        if (
          node.x === position.x &&
          node.y === position.y &&
          node.fx === undefined &&
          node.fy === undefined
        ) return node

        changed = true
        return {
          ...node,
          ...position,
          fx: undefined,
          fy: undefined,
        }
      })

      return changed ? updated : current
    })
  }

  const createNote = trackOperation(async () => {
    const title = newTitle.trim()
    if (!title || !workspaceId || creatingNoteRef.current) return
    creatingNoteRef.current=true
    setCreatingNote(true)

    const connectionSourceId = !createInCollection && nodes.some(node => node.id === selectedId)
      ? selectedId
      : ''
    const folder = folders.find(item => item.id === newNoteFolder)
    const folderId = folder?.id ?? null
    const color = folder?.color ?? '#83def4'

    try {
      setSaveStatus('saving')
      setSaveError('')

      const result = await apiRequest<{
        note: {
          id: string
          title: string
          color: string
          content: NoteContent
          folderId: string | null
        }
      }>(`/api/workspaces/${workspaceId}/notes`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          color,
          content: emptyNoteContent(),
          folderId,
        }),
      })

      const note: NoteNode = {
        id: result.note.id,
        name: result.note.title,
        group: folder?.name ?? 'Unfiled',
        folderId: result.note.folderId,
        color: result.note.color,
        content: normalizeNoteContent(result.note.content),
      }

      let collectionError=''
      if(createInCollection){
        try{
          const path='/api/workspaces/'+workspaceId+'/organizer'
          const data=await apiRequest<OrganizerData>(path)
          await saveGroups(apiRequest,path,data,addMembers(data.groups,createInCollection.id,[note.id]))
        }catch(cause){
          collectionError='Note created, but could not add to collection. Use Collections above to retry. '+(cause instanceof Error?cause.message:'')
        }
      }
      setNodes(current => [...current, note])
      freshNote.current=note.id
      setSelectedId(note.id)
      setActiveView('Note')
      setNewTitle('')
      setShowCreate(false)
      setCreateInCollection(undefined)
      if(collectionError){
        setSaveStatus('error')
        setSaveError(collectionError)
        return
      }

      if (connectionSourceId && connectionSourceId !== note.id) {
        try {
          const connectionResult = await apiRequest<{
            link: { source: string; target: string }
          }>(`/api/workspaces/${workspaceId}/links`, {
            method: 'POST',
            body: JSON.stringify({ sourceId: connectionSourceId, targetId: note.id }),
          })
          setLinks(current => [...current, connectionResult.link])
        } catch (connectionCause) {
          setSaveStatus('error')
          setSaveError(
            connectionCause instanceof Error
              ? `Note created, but its automatic connection failed: ${connectionCause.message}`
              : 'Note created, but its automatic connection failed.'
          )
          setConnectionMode('connect')
          setConnectionSearch('')
          setShowConnect(true)
          return
        }
      }

      setSaveStatus('saved')
      setSaveError('')
    } catch (cause) {
      setSaveStatus('error')
      setSaveError(cause instanceof Error ? cause.message : 'Could not create note')
    } finally {creatingNoteRef.current=false;setCreatingNote(false)}
  })

  const moveNoteToFolder = trackOperation(async (noteId: string, folderId: string | null) => {
    const note = nodes.find(item => item.id === noteId)
    if (!note || !workspaceId || note.folderId === folderId) return

    const folder = folderId === null ? undefined : folders.find(item => item.id === folderId)
    const group = folder?.name ?? 'Unfiled'
    const color = folder?.color ?? '#83def4'

    try {
      setSaveError('')
      await apiRequest<{ note: { id: string; folderId: string | null } }>(
        `/api/workspaces/${workspaceId}/notes/${noteId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ folderId, color }),
        },
      )

      setNodes(current => current.map(item =>
        item.id === noteId
          ? { ...item, folderId, group, color }
          : item
      ))
      setSaveStatus('saved')
    } catch (cause) {
      setSaveStatus('error')
      setSaveError(cause instanceof Error ? cause.message : 'Could not move note')
    }
  })

  const openEditFolder = (folder: NoteFolder) => {
    if (!folder.id) return
    setEditingFolder(folder)
    setEditFolderName(folder.name)
    setEditFolderColor(folder.color)
    setEditFolderError('')
  }

  const updateFolder = trackOperation(async () => {
    const folder = editingFolder
    const name = editFolderName.trim()
    const color = editFolderColor.trim()

    if (!folder?.id || !workspaceId) return
    if (!name) {
      setEditFolderError('Enter a folder name.')
      return
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
      setEditFolderError('Enter a valid HEX color, such as #83def4.')
      return
    }
    if (folders.some(item =>
      item.id !== folder.id &&
      item.name.toLowerCase() === name.toLowerCase()
    )) {
      setEditFolderError('A folder with that name already exists.')
      return
    }

    try {
      setEditFolderError('')
      setSaveStatus('saving')
      setSaveError('')

      const result = await apiRequest<{
        folder: { id: string; name: string; color: string }
      }>(`/api/workspaces/${workspaceId}/folders/${folder.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, color }),
      })

      const updated = result.folder

      setFolders(current => current.map(item =>
        item.id === updated.id
          ? { id: updated.id, name: updated.name, color: updated.color }
          : item
      ))
      setNodes(current => current.map(node =>
        node.folderId === updated.id
          ? { ...node, group: updated.name, color: updated.color }
          : node
      ))
      setExpandedGroups(current => current.map(group =>
        group === folder.name ? updated.name : group
      ))
      setEditingFolder(null)
      setSaveStatus('saved')
      setSaveError('')
    } catch (cause) {
      setEditFolderError(cause instanceof Error ? cause.message : 'Could not update folder')
      setSaveStatus('error')
      setSaveError(cause instanceof Error ? cause.message : 'Could not update folder')
    }
  })

  const createFolder = trackOperation(async () => {
    const name = newFolderName.trim()
    if (
      !name ||
      !workspaceId ||
      folders.some(folder => folder.name.toLowerCase() === name.toLowerCase())
    ) return

    try {
      setSaveStatus('saving')
      setSaveError('')

      const result = await apiRequest<{
        folder: { id: string; name: string; color: string }
      }>(`/api/workspaces/${workspaceId}/folders`, {
        method: 'POST',
        body: JSON.stringify({ name, color: newFolderColor }),
      })

      setFolders(current => [...current, {
        id: result.folder.id,
        name: result.folder.name,
        color: result.folder.color,
      }])
      setExpandedGroups(current => [...current, result.folder.name])
      setNewFolderName('')
      setNewFolderColor('#83def4')
      setShowCreateFolder(false)
      setSaveStatus('saved')
    } catch (cause) {
      setSaveStatus('error')
      setSaveError(cause instanceof Error ? cause.message : 'Could not create folder')
    }
  })

  const saveNote = (noteId: string, patch: { title?: string; content?: NoteContent }) => {
    if (!workspaceId || !noteId) return
    saves.enqueue(noteId,patch,async merged => {
      await apiRequest(`/api/workspaces/${workspaceId}/notes/${noteId}`, {
        method:'PATCH', body:JSON.stringify(merged),
      })
    })
  }

  const updateTitle = (title: string) => {
    const noteId = selectedId
    const name = title.trim()
    if (!noteId || !name) return

    setNodes(current => current.map(node =>
      node.id === noteId ? { ...node, name } : node
    ))
    saveNote(noteId, { title: name })
  }

  const updateContent = (content: NoteContent) => {
    const noteId = selectedId
    if (!noteId) return

    setNodes(current => current.map(node =>
      node.id === noteId ? { ...node, content } : node
    ))
    saveNote(noteId, { content })
  }

  const deleteNote = trackOperation(async (noteId: string) => {
    const note = nodes.find(item => item.id === noteId)
    if (!note || !workspaceId) return

    if (!window.confirm(`Delete "${note.name}"? This cannot be undone.`)) return

    try {
      setSaveStatus('saving')
      setSaveError('')

      if (!await saves.flush(noteId,true)) {
        throw new Error('The note has an unsaved change. Resolve the save error before deleting.')
      }

      await apiRequest<{ deleted: boolean }>(
        `/api/workspaces/${workspaceId}/notes/${noteId}`,
        { method: 'DELETE' },
      )

      setNodes(current => current.filter(item => item.id !== noteId))
      setLinks(current => current.filter(link => {
        const sourceId = typeof link.source === 'object' ? link.source.id : link.source
        const targetId = typeof link.target === 'object' ? link.target.id : link.target
        return sourceId !== noteId && targetId !== noteId
      }))

      const nextNote = nodes.find(item => item.id !== noteId)
      setSelectedId(nextNote?.id ?? '')
      if (!nextNote) setActiveView('Graph')
      setSaveStatus('saved')
    } catch (cause) {
      setSaveStatus('error')
      setSaveError(cause instanceof Error ? cause.message : 'Could not delete note')
    }
  })

  const isConnectedToSelected = (otherId: string) => links.some(link => {
    const sourceId = typeof link.source === 'object' ? link.source.id : link.source
    const targetId = typeof link.target === 'object' ? link.target.id : link.target
    return (
      (sourceId === selectedId && targetId === otherId) ||
      (sourceId === otherId && targetId === selectedId)
    )
  })

  const toggleConnection = trackOperation(async (otherId: string) => {
    const sourceId = selectedId
    if (!sourceId || !workspaceId || otherId === sourceId) return

    const getId = (value: string | { id: string }) =>
      typeof value === 'object' ? value.id : value

    const exists = links.some(link =>
      (getId(link.source) === sourceId && getId(link.target) === otherId) ||
      (getId(link.source) === otherId && getId(link.target) === sourceId)
    )

    try {
      setSaveError('')

      if (exists) {
        await apiRequest<{ deleted: boolean }>(
          `/api/workspaces/${workspaceId}/links/${sourceId}/${otherId}`,
          { method: 'DELETE' },
        )

        setLinks(current => current.filter(link =>
          !(
            (getId(link.source) === sourceId && getId(link.target) === otherId) ||
            (getId(link.source) === otherId && getId(link.target) === sourceId)
          )
        ))
      } else {
        const result = await apiRequest<{
          link: { source: string; target: string }
        }>(`/api/workspaces/${workspaceId}/links`, {
          method: 'POST',
          body: JSON.stringify({ sourceId, targetId: otherId }),
        })

        setLinks(current => {
          const alreadyPresent = current.some(link =>
            (getId(link.source) === sourceId && getId(link.target) === otherId) ||
            (getId(link.source) === otherId && getId(link.target) === sourceId)
          )

          return alreadyPresent ? current : [...current, result.link]
        })
      }

      setSaveStatus('saved')
    } catch (cause) {
      setSaveStatus('error')
      setSaveError(cause instanceof Error ? cause.message : 'Could not update connection')
    }
  })

  const connectionCount = links.filter(link =>
    link.source === selectedId || link.target === selectedId ||
    (typeof link.source === 'object' && (link.source as { id: string }).id === selectedId) ||
    (typeof link.target === 'object' && (link.target as { id: string }).id === selectedId)
  ).length

  const switchWorkspace = async (target: WorkspaceSummary | { newName: string } | { signOut: true }, openId?:string) => {
    if (switchingRef.current) return
    setWorkspaceSwitchError('')
    if (workspaceOperations.current || hasActiveMediaUploads()) {
      setWorkspaceSwitchError('Please wait for the current operation or upload to finish, then try again.')
      return
    }

    // Commit any title edit before draining the autosave queue.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    switchingRef.current = true
    setTransitionMessage('signOut' in target ? 'Saving changes and signing out…' : 'Saving changes and opening workspace…')
    setSwitchingWorkspace(true)
    try {
      if (!await saves.flushBeforeSwitch()) {
        throw new Error('A note could not be saved. Your workspace is still open. Check the save error and try again.')
      }
      if (workspaceOperations.current || hasActiveMediaUploads()) {
        throw new Error('Please wait for the current operation to finish, then try again.')
      }
      if ('signOut' in target) {
        // Sign out on the server, including revocation of the current authenticated session.
        const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
        if (!response.ok && response.status !== 401) {
          const body = await response.json().catch(() => null)
          throw new Error(typeof body?.error === 'string' ? body.error : 'Could not sign out. Please try again.')
        }
        onSignedOut()
        return
      }
      let destination: WorkspaceSummary
      if ('newName' in target) {
        const result = await apiRequest<{workspace: WorkspaceSummary}>('/api/workspaces', {
          method: 'POST', body: JSON.stringify({ name: target.newName }),
        })
        destination = result.workspace
      } else {
        destination = target
      }
      if (destination.id === workspaceId) {
        switchingRef.current = false
        setSwitchingWorkspace(false)
        return
      }
      const data = await loadWorkspaceData({id:destination.id,name:destination.name})
      if(openId&&!data.nodes.some(n=>n.id===openId))throw Error('Note no longer available')
      onSwitch(openId?{...data,openId}:data)
    } catch (cause) {
      setWorkspaceSwitchError(cause instanceof Error ? cause.message : 'Could not complete this action.')
      switchingRef.current = false
      setSwitchingWorkspace(false)
    }
  }

  const handleWorkspaceLoaded = (
    loadedNodes: NoteNode[],
    loadedFolders: NoteFolder[],
    loadedLinks: NoteLink[],
    loadedWorkspaceName: string,
    loadedWorkspaceId: string,
  ) => {
    setNodes(loadedNodes)
    setFolders(loadedFolders.filter(folder => folder.id !== null))
    setLinks(loadedLinks)
    setSelectedId(loadedNodes[0]?.id ?? '')
    setExpandedGroups(loadedFolders.filter(folder => folder.id !== null).map(folder => folder.name))
    setWorkspaceName(loadedWorkspaceName)
    setWorkspaceId(loadedWorkspaceId)
    setBackendReady(true)
  }

  if (!backendReady) {
    return <BackendGate onWorkspaceLoaded={handleWorkspaceLoaded} />
  }

  return (
    <>
    <div className="app-shell nn-studio" inert={switchingWorkspace}>
      <nav className="icon-rail">
        <button type="button" className="rail-brand atlas-brand" aria-label="All workspaces graph" title="All workspaces graph" aria-pressed={activeView==='Atlas'} onClick={async()=>{
          if(activeView==='Atlas'){setActiveView('Graph');return}
          if(workspaceOperations.current||hasActiveMediaUploads()||!await saves.flushBeforeSwitch()){setWorkspaceSwitchError('Finish saving or uploading before opening the graph.');return}
          setActiveView('Atlas')
        }}>
          <svg className="nn-mark" aria-hidden="true" viewBox="25 77 95 100">
  <path d="M50 94L102 106L74 150Z M74 150L38 162"
    fill="none" stroke="var(--nn-violet)"
    strokeWidth="8" strokeLinejoin="round" />
  <g fill="currentColor">
    <circle cx="50" cy="94" r="14" />
    <circle cx="74" cy="150" r="14" />
  </g>
  <g fill="var(--nn-violet)">
    <circle cx="102" cy="106" r="14" />
    <circle cx="38" cy="162" r="10" />
  </g>
</svg>
        </button>
        <button className={`rail-button ${activeView === "Graph" ? "active" : ""}`} title="Knowledge graph" onClick={() => setActiveView("Graph")}><GraphMark size={17} /></button>
        <button className={`rail-button ${activeView === "All Notes" ? "active" : ""}`} title="All notes" onClick={() => setActiveView("All Notes")}><FileText size={17} /></button>
        <button className={`rail-button ${activeView==='Folders'?'active':''}`} title="Folders" aria-label="Folders" onClick={()=>setActiveView('Folders')}><FolderOpen size={17} /></button>
        <button className={`rail-button ${activeView === "Calendar" ? "active" : ""}`} title="Calendar" onClick={() => setActiveView("Calendar")}><CalendarDays size={17} /></button>
        <div className="rail-spacer" />
        <button className={'rail-button'+(activeView==='Sparks'?' active':'')} title="Study Sparks" aria-label="Study Sparks" aria-pressed={activeView==='Sparks'} onClick={()=>setActiveView(activeView==='Sparks'?'Graph':'Sparks')}><Gamepad2 size={18}/></button>
        <button className={`rail-button ${activeView === "Settings" ? "active" : ""}`} title="Settings" onClick={() => setActiveView("Settings")}><Settings size={17} /></button>
      </nav>
      <aside className="sidebar" style={activeView==='Atlas'||activeView==='Sparks'?{display:'none'}:undefined}>
        <WorkspacePicker current={{ id: workspaceId, name: workspaceName }}
          triggerRef={workspaceTrigger} disabled={switchingWorkspace} load={listWorkspaces}
          onChoose={workspace => void switchWorkspace(workspace)}
          onCreate={name => void switchWorkspace({newName: name})}
        />

        <div className="sidebar-section">
          <div className="section-label">Workspace</div>
          <button className={`nav-item ${activeView === 'Graph' ? 'active' : ''}`} onClick={() => setActiveView('Graph')}>
            <GraphMark size={17} /><span>Knowledge Graph</span><span className="nav-count">{nodes.length}</span>
          </button>
          <button className={`nav-item ${activeView === 'All Notes' ? 'active' : ''}`} onClick={() => setActiveView('All Notes')}>
            <FileText size={17} /><span>All Notes</span><span className="nav-count">{nodes.length}</span>
          </button>
          <button className="nav-item" onClick={() => setShowCreate(true)}>
            <Plus size={17} /><span>New Note</span>
          </button>
          <button className={`nav-item ${activeView==='Collections'?'active':''}`} onClick={()=>setActiveView('Collections')}>
            <Layers size={17} /><span>Collections</span>
          </button>
        </div>

        <div className="sidebar-section network-tree">
          <div className="tree-heading">
            <span className="section-label">Your network</span>
            <div className="tree-heading-actions">
              <button className="tree-add" title="Create folder" onClick={() => setShowCreateFolder(true)}><Folder size={13} /></button>
              <button className="tree-add" title="Create note" onClick={() => setShowCreate(true)}><Plus size={14} /></button>
            </div>
          </div>
          {folders.filter(folder => folder.id !== null).map((folder, index) => {
            const group = folder.name
            const groupNodes = nodes.filter(node => node.folderId === folder.id)
            const expanded = expandedGroups.includes(group)
            return (
              <div className="tree-group" key={folder.id ?? 'unfiled'}>
                <div className="tree-folder-row">
                  <button className="tree-folder" onClick={() => setExpandedGroups(current => expanded ? current.filter(item => item !== group) : [...current, group])}>
                    {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <Folder size={15} className={`folder-icon folder-${index}`} style={{ color: folder.color }} />
                    <span>{group}</span>
                    <span className="tree-count">{groupNodes.length}</span>
                  </button>
                  {folder.id && (
                    <button
                      type="button"
                      className="tree-folder-edit"
                      title={`Edit ${group}`}
                      aria-label={`Edit ${group}`}
                      onClick={() => openEditFolder(folder)}
                    >
                      <MoreHorizontal size={15} />
                    </button>
                  )}
                </div>
                {expanded && <div className="tree-children">
                  {groupNodes.map(node => (
                    <button key={node.id} className={`tree-note ${selectedId === node.id ? 'selected' : ''}`} onClick={() => { setSelectedId(node.id); setActiveView('Note'); }} title={node.name} draggable={activeView==='Collections'} onDragStart={e=>dragNotes(e.dataTransfer,'/api/workspaces/'+workspaceId+'/organizer',[node.id],node.name)}>
                      <FileText size={13} />
                      <span>{node.name}</span>
                    </button>
                  ))}
                  {groupNodes.length === 0 && <div className="tree-empty">No notes yet</div>}
                </div>}
              </div>
            )
          })}
          {nodes.filter(node => node.folderId === null).map(node => (
            <button
              type="button"
              key={node.id}
              className={`tree-note tree-root-note ${selectedId === node.id ? 'selected' : ''}`}
              onClick={() => { setSelectedId(node.id); setActiveView('Note'); }}
              title={node.name}
              draggable={activeView==='Collections'} onDragStart={e=>dragNotes(e.dataTransfer,'/api/workspaces/'+workspaceId+'/organizer',[node.id],node.name)}
            >
              <FileText size={15} />
              <span>{node.name}</span>
            </button>
          ))}
        </div>

        <div className="sidebar-bottom">
          <button className={`nav-item ${activeView === "Settings" ? "active" : ""}`} onClick={() => setActiveView("Settings")}><Settings size={17} /><span>Settings</span></button>
          <AccountMenu variant="sidebar" profile={profile} identity={accountIdentity} workspace={workspaceName}
            disabled={switchingWorkspace}
            onSettings={() => setActiveView('Settings')}
            onWorkspaces={() => workspaceTrigger.current?.click()}
            onSignOut={() => void switchWorkspace({signOut:true})}
          />
        </div>
      </aside>

      <main className="main-area">
        {activeView==='Sparks'?(
          <Sparks request={apiRequest}
            initial={selectedId} reduced={prefs.motion==='Reduced'} back={()=>setActiveView('Graph')}
            open={(space,id)=>{
              if(space.id===workspaceId){
                if(!nodes.some(n=>n.id===id)){setWorkspaceSwitchError('Refresh to load this newly added note.');return}
                setSelectedId(id)
                setActiveView('Note')
              }else void switchWorkspace(space,id)
            }}/>
        ):activeView==='Atlas'?(
          <Atlas prefs={prefs} current={workspaceId} request={apiRequest} run={fn=>trackOperation(fn)()} back={()=>setActiveView('Graph')}
            open={(space,id)=>{
              if(space.id===workspaceId){
                if(id&&!nodes.some(n=>n.id===id)){setWorkspaceSwitchError('Refresh to load this newly added note.');return}
                if(id)setSelectedId(id)
                setActiveView(id?'Note':'Graph')
              }else void switchWorkspace(space,id)
            }}
            create={async(space,title)=>{
              const result=await apiRequest<{note:{id:string,title:string,color:string,content:NoteContent}}>('/api/workspaces/'+space.id+'/notes',{
                method:'POST',body:JSON.stringify({title,color:'#83def4',folderId:null,content:emptyNoteContent()})
              })
              const n=result.note
              if(space.id===workspaceId)setNodes(old=>[...old,{id:n.id,name:n.title,color:n.color,content:normalizeNoteContent(n.content),group:'Unfiled',folderId:null}])
              return {id:n.id,title:n.title,color:n.color,hub:space.id}
            }}/>
        ):activeView === 'Calendar' ? (
          <PreferenceContext.Provider value={prefs}><Calendar key={workspaceId} workspaceId={workspaceId} /></PreferenceContext.Provider>
        ) : activeView === 'Settings' ? (
          <SettingsPage initial={prefs} ready={prefsReady} failed={prefsFailed} retry={()=>retryPrefs(n=>n+1)} changed={setPrefs} />
        ) : (
          <>
        <header className="topbar">
          <div className="breadcrumb">
            <span title={workspaceName}>{workspaceName}</span><span className="crumb-separator">/</span>
            <strong>{activeView === "Note" && selectedNode ? selectedNode.name : activeView}</strong>
          </div>
          <div className="topbar-actions">
            <div className="search-box">
              <Search size={16} />
              <input
                value={search}
                onFocus={() => setShowSearchResults(true)}
                onChange={event => {
                  setSearch(event.target.value)
                  setSearchTarget(null)
                  setShowSearchResults(true)
                }}
                onKeyDown={event => {
                  if (event.key === 'Escape') setShowSearchResults(false)
                }}
                placeholder="Search your network..."
              />
              {search && (
                <button className="clear-search" onClick={() => {
                  setSearch('')
                  setSearchTarget(null)
                  setShowSearchResults(false)
                }}>
                  <X size={13}/>
                </button>
              )}
              <kbd><Command size={10}/> K</kbd>

              {showSearchResults && searchTerm && (
                <div className="search-results">
                  {folderMatches.length > 0 && (
                    <>
                      <div className="search-results-heading">FOLDERS</div>
                      {folderMatches.map(folder => (
                        <button
                          className="search-result"
                          key={`folder-${folder.name}`}
                          onClick={() => {
                            setSearch(folder.name)
                            setSearchTarget({ type: 'folder', value: folder.id ?? '' })
                            setShowSearchResults(false)
                          }}
                        >
                          <Folder size={15} style={{ color: folder.color }} />
                          <span className="search-result-name">{folder.name}</span>
                          <span className="search-result-type">Folder</span>
                        </button>
                      ))}
                    </>
                  )}

                  {noteMatches.length > 0 && (
                    <>
                      <div className="search-results-heading">NOTES</div>
                      {noteMatches.map(node => (
                        <button
                          className="search-result"
                          key={`note-${node.id}`}
                          onClick={() => {
                            setSearch(node.name)
                            setSearchTarget({ type: 'note', value: node.id })
                            setShowSearchResults(false)
                          }}
                        >
                          <FileText size={15} style={{ color: folders.find(folder => folder.name === node.group)?.color ?? '#83def4' }} />
                          <span className="search-result-name">{node.name}</span>
                          <span className="search-result-type">{node.group}</span>
                        </button>
                      ))}
                    </>
                  )}

                  {folderMatches.length === 0 && noteMatches.length === 0 && (
                    <div className="search-no-results">No matching folders or notes</div>
                  )}
                </div>
              )}
            </div>
            <button className="icon-button" title="Share network"><Share2 size={17}/></button>
            {activeView === 'Graph' && <button className="icon-button nn-details" type="button"
              aria-label="Toggle note details" aria-pressed={showInspector}
              title="Toggle note details" onClick={() => setShowInspector(value => !value)}>
              <PanelRightClose size={17}/>
            </button>}
            <AccountMenu profile={profile} identity={accountIdentity} workspace={workspaceName}
              disabled={switchingWorkspace}
              onSettings={() => setActiveView('Settings')}
              onWorkspaces={() => workspaceTrigger.current?.click()}
              onSignOut={() => void switchWorkspace({signOut:true})}
            />
          </div>
        </header>

        <div className="view-heading">
          <div>
            <div className="eyebrow"><Sparkles size={12}/> YOUR KNOWLEDGE SPACE</div>
            <h1>{activeView === 'Graph' ? 'Knowledge Graph' : activeView}</h1>
            <p>Explore the connections between your ideas.</p>
          </div>
          <div className="view-actions">
            <div className="graph-stat"><span className="stat-dot purple" />{nodes.length} <span>nodes</span></div>
            <div className="graph-stat"><span className="stat-dot teal" />{links.length} <span>connections</span></div>
            <button className="primary-button" onClick={() => setShowCreate(true)}><Plus size={16}/> New note</button>
          </div>
        </div>

        <div className="workspace-content">
          <section className="graph-panel">
            <>
              <div
                className="graph-canvas"
                ref={graphContainer}
                style={{ display: activeView === 'Graph' ? 'flex' : 'none' }}
              >
                <div className="graph-glow glow-one"/>
                <div className="graph-glow glow-two"/>
                {memory.error&&<span className="layout-warning">{memory.error}</span>}
                <ForceGraph2D
                  ref={graphRef}
                  graphData={graphData}
                  width={graphSize.width}
                  height={graphSize.height}
                  backgroundColor="rgba(0,0,0,0)"
                  nodeId="id"
                  nodeLabel="name"
                  nodeColor={(node) => {
                    const highlighted = !searchTarget ||
                      (searchTarget.type === 'folder'
                        ? String(node.folderId) === searchTarget.value
                        : String(node.id) === searchTarget.value)
                    if (!highlighted) return '#253943'
                    return folders.find(folder => folder.id === node.folderId)?.color ?? '#83def4'
                  }}
                  nodeCanvasObject={(node, ctx, globalScale) => {
                    const item = node as typeof node & {
                      x?: number
                      y?: number
                      degree?: number
                      color: string
                      name: string
                      id: string
                    }

                    if (typeof item.x !== 'number' || typeof item.y !== 'number') return

                    const folderColor = folders.find(folder => folder.id === node.folderId)?.color ?? '#83def4'
                    const isHighlighted = !searchTarget ||
                      (searchTarget.type === 'folder'
                        ? String(node.folderId) === searchTarget.value
                        : item.id === searchTarget.value)
                    const selected = item.id === selectedId
                    const light = document.documentElement.dataset.theme === 'light'
                    const radius = (prefs.size==="Large"?1.25:prefs.size==="Small"?.8:1)*Math.min(1.8 + Math.sqrt(item.degree ?? 0) * 1.15, (6 + Math.min(5, Math.sqrt(item.degree ?? 0) * 1.6)) / globalScale)
                    ctx.save()
                    ctx.globalAlpha = isHighlighted ? 1 : 0.23
                    ctx.beginPath()
                    ctx.arc(item.x, item.y, radius, 0, Math.PI * 2)
                    ctx.fillStyle = folderColor
                    ctx.fill()
                    if (selected) {
                      ctx.beginPath()
                      ctx.arc(item.x, item.y, radius + 3 / globalScale, 0, Math.PI * 2)
                      ctx.lineWidth = 1.2 / globalScale
                      ctx.strokeStyle = light ? '#4b515b' : '#e1dfd9'
                      ctx.stroke()
                    }
                    if (selected || prefs.labels==='Always' || (prefs.labels==='Auto' && globalScale > 0.55)) {
                      ctx.font = (selected ? '600 ' : '400 ') + (parseInt(prefs.labelSize,10) / globalScale) + 'px system-ui, sans-serif'
                      ctx.textAlign = 'center'
                      ctx.textBaseline = 'top'
                      ctx.fillStyle = light ? '#303640' : selected ? '#faf8f4' : '#d3d1ce'
                      const label = item.name.length > 34 ? item.name.slice(0, 33) + '…' : item.name
                      ctx.fillText(label, item.x, item.y + radius + (selected ? 7 : 4) / globalScale)
                    }

                    ctx.restore()
                  }}
                  nodeVal={(node) => {
                    const degree = (node as typeof node & { degree: number }).degree
                    const baseSize = 2 + Math.sqrt(degree) * 2.2
                    return baseSize + (node.id === selectedId ? 1.2 : 0)
                  }}
                  nodeRelSize={2.2}
                  linkColor={(link) => {
                    const edge = link as unknown as {
                      source: string | { id: string }
                      target: string | { id: string }
                    }
                    const sourceId = typeof edge.source === 'object' ? edge.source.id : edge.source
                    const targetId = typeof edge.target === 'object' ? edge.target.id : edge.target
                    const sourceNode = nodes.find(item => item.id === String(sourceId))
                    const targetNode = nodes.find(item => item.id === String(targetId))
                    const isLightTheme = document.documentElement.dataset.theme === 'light'

                    if (sourceNode && targetNode && sourceNode.folderId === targetNode.folderId) {
                      const color = folders.find(folder => folder.id === sourceNode.folderId)?.color
                      if (color && /^#[0-9A-Fa-f]{6}$/.test(color)) {
                        const red = parseInt(color.slice(1, 3), 16)
                        const green = parseInt(color.slice(3, 5), 16)
                        const blue = parseInt(color.slice(5, 7), 16)
                        return `rgba(${red}, ${green}, ${blue}, ${isLightTheme ? 0.58 : 0.38})`
                      }
                    }

                    return isLightTheme ? 'rgba(60,67,76,0.36)' : 'rgba(203,201,196,0.34)'
                  }}
                  linkWidth={() => document.documentElement.dataset.theme === 'light' ? 1.15 : 0.8}
                  linkDirectionalParticles={prefs.particles==='On' && prefs.motion!=='Reduced' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0}
                  linkDirectionalParticleWidth={1}
                  linkDirectionalParticleColor={() => document.documentElement.dataset.theme === 'light' ? 'rgba(40,50,56,.46)' : 'rgba(225,224,220,.42)'}
                  linkDirectionalParticleSpeed={(link) => {
                    const edge = link as unknown as {
                      source: string | { id: string }
                      target: string | { id: string }
                    }
                    const source = typeof edge.source === 'object' ? edge.source.id : edge.source
                    const target = typeof edge.target === 'object' ? edge.target.id : edge.target
                    const key = `${source}:${target}`
                    let hash = 2166136261
                    for (let i = 0; i < key.length; i++) {
                      hash = Math.imul(hash ^ key.charCodeAt(i), 16777619)
                    }
                    return 0.0012 + ((hash >>> 0) % 1800) / 1000000
                  }}
                  onRenderFramePost={() => {
                    const frameLinks = graphData.links as PulseLink[]

                    frameLinks.forEach(link => {
                      const sourceId = typeof link.source === 'object' ? link.source.id : link.source
                      const targetId = typeof link.target === 'object' ? link.target.id : link.target
                      const key = `${sourceId}:${targetId}`

                      let pulseState = pulseStates.current.get(key)
                      if (!pulseState) {
                        pulseState = {
                          lastProgress: 0,
                          completedTrips: 0,
                          nextDoubleAt: 30 + Math.floor(Math.random() * 31),
                          pendingFrames: -1,
                        }
                        pulseStates.current.set(key, pulseState)
                      }

                      const normalPhoton = link.__photons?.find(photon => !photon.__singleHop)
                      const progress = normalPhoton?.__progressRatio

                      if (typeof progress !== 'number') return

                      if (progress < pulseState.lastProgress && pulseState.lastProgress > 0.9) {
                        pulseState.completedTrips += 1

                        if (
                          pulseState.completedTrips >= pulseState.nextDoubleAt &&
                          pulseState.pendingFrames < 0
                        ) {
                          pulseState.completedTrips = 0
                          pulseState.nextDoubleAt = 30 + Math.floor(Math.random() * 31)
                          pulseState.pendingFrames = 3
                        }
                      }

                      pulseState.lastProgress = progress

                      if (pulseState.pendingFrames >= 0) {
                        if (pulseState.pendingFrames === 0) {
                          graphRef.current?.emitParticle(link)
                          pulseState.pendingFrames = -1
                        } else {
                          pulseState.pendingFrames -= 1
                        }
                      }
                    })
                  }}
                  onNodeClick={(node) => {
                    const id = String(node.id)
                    const now = Date.now()
                    const previous = lastNodeClick.current

                    setSelectedId(id)

                    if (previous && previous.id === id && now - previous.time < 400) {
                      setActiveView('Note')
                      lastNodeClick.current = null
                    } else {
                      lastNodeClick.current = { id, time: now }
                    }
                  }}
                  onEngineTick={memory.restore}
                  onNodeDrag={node=>{
                    memory.begin()
                    if(dragStability.current.begin(node,graphData)){
                      graphRef.current?.d3Force('dragStability',dragStability.current.force)
                    }
                  }}
                  onNodeDragEnd={node=>{dragStability.current.end(node);memory.end()}}
                  onEngineStop={()=>{
                    dragStability.current.settle();memory.settle()
                    persistGraphPositions()
                  }}
                  cooldownTicks={300}
                  d3AlphaDecay={0.06}
                  enableNodeDrag
                  enableZoomInteraction
                  enablePanInteraction
                />
              </div>
              {activeView==='Folders'||activeView==='Collections' ? (
                <Organizer key={workspaceId+activeView} folders={folders} nodes={nodes} links={links}
                 collections={activeView==='Collections'} initial=''
                 request={apiRequest} path={'/api/workspaces/'+workspaceId+'/organizer'}
                 open={id=>{setSelectedId(id);setActiveView('Note')}}
                 create={()=>setShowCreateFolder(true)} createNote={group=>{setCreateInCollection(group);setNewNoteFolder('');setNewTitle('');setShowCreate(true)}} edit={openEditFolder}
                 run={fn=>trackOperation(fn)()}
                 flush={()=>saves.flushBeforeSwitch()}
                 moved={(ids,folderId,color)=>setNodes(old=>old.map(n=>ids.includes(n.id)?{...n,folderId,color,group:folders.find(f=>f.id===folderId)?.name??'Unfiled'}:n))}/>
              ) : activeView === 'Note' ? (
              <article className="note-page">
                {selectedNode ? (
                  <>
                    <div className="note-editor-main">
                      <div className="note-page-heading">
                        <div className="note-page-actions">
                          <CollectionMenu key={selectedNode.id} id={selectedNode.id} name={selectedNode.name} path={'/api/workspaces/'+workspaceId+'/organizer'} request={apiRequest} run={fn=>trackOperation(fn)()}/>
                          <span className="note-save-button" role="status">
                            {(noteState?.status ?? saveStatus) === 'saving' ? 'Saving…' : (noteState?.status ?? saveStatus) === 'error' ? 'Save failed' : 'Saved'}
                          </span>
                          <button
                            type="button"
                            className="note-delete-button"
                            onClick={() => deleteNote(selectedNode.id)}
                            aria-label="Delete note"
                            title="Delete note"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                        <div className="note-category">
                          <span className="category-dot" style={{ background: selectedNode.color }} />
                          {selectedNode.group.toUpperCase()}
                        </div>
                        <label className="note-folder-control">
                          <span>Folder</span>
                          <select
                            aria-label="Move note to folder"
                            value={selectedNode.folderId ?? ''}
                            onChange={event => moveNoteToFolder(
                              selectedNode.id,
                              event.target.value || null
                            )}
                          >
                            <option value="">No folder</option>
                            {folders.filter(folder => folder.id !== null).map(folder => (
                              <option key={folder.id ?? 'unfiled'} value={folder.id ?? ''}>{folder.name}</option>
                            ))}
                          </select>
                        </label>
                        <input
                          key={selectedNode.id}
                          className="note-title-input"
                          aria-label="Note title"
                          defaultValue={selectedNode.name}
                          onBlur={event => updateTitle(event.currentTarget.value)}
                          onKeyDown={event => {
                            if (event.key === 'Enter') event.currentTarget.blur()
                            if (event.key === 'Escape') {
                              event.currentTarget.value = selectedNode.name
                              event.currentTarget.blur()
                            }
                          }}
                        />
                        {saveStatus === 'error' && saveError && (
                          <p role="alert">{saveError}</p>
                        )}
                        {noteState?.status === 'error' && <p role="alert">{noteState.message}
                          <button type="button" onClick={() => void saves.flush(selectedNode.id,true)}>Retry save</button>
                        </p>}
                      </div>
                      <RichTextEditor spell={prefs.spell}
                        key={selectedNode.id}
                        mediaBase={`/api/workspaces/${workspaceId}/notes/${selectedNode.id}/attachments`}
                        content={selectedNode.content}
                        onChange={updateContent}
                      />
                      <button className="note-back-graph" onClick={() => setActiveView('Graph')}>
                        <GraphMark size={15} /> Return to Knowledge Graph
                      </button>
                    </div>
                    <aside className="note-page-connections">
                      <div className="connection-actions">
                        <button
                          className="connect-notes-button"
                          onClick={() => {
                            setConnectionMode('connect')
                            setConnectionSearch('')
                            setShowConnect(true)
                          }}
                        >
                          <Plus size={15} /> Connect a note
                        </button>
                        <button
                          className="disconnect-notes-button"
                          onClick={() => {
                            setConnectionMode('disconnect')
                            setConnectionSearch('')
                            setShowConnect(true)
                          }}
                        >
                          <X size={15} /> Disconnect a note
                        </button>
                      </div>
                      <div className="connection-heading">
                        <span>Connected notes</span>
                        <span className="connection-count">{connectionCount}</span>
                      </div>
                      {links.map(link => {
                        const sourceId = typeof link.source === 'object' ? link.source.id : link.source
                        const targetId = typeof link.target === 'object' ? link.target.id : link.target
                        if (sourceId !== selectedId && targetId !== selectedId) return null
                        const otherId = sourceId === selectedId ? targetId : sourceId
                        const other = nodes.find(node => node.id === otherId)
                        if (!other) return null
                        return (
                          <button className="connected-note" key={`${sourceId}-${targetId}`} onClick={() => setSelectedId(other.id)}>
                            <span className="list-node-dot" style={{ background: other.color }} />
                            <span>{other.name}</span>
                            <span className="connection-arrow">↗</span>
                          </button>
                        )
                      })}
                    </aside>
                  </>
                ) : <p>Select a note from the sidebar.</p>}
              </article>
                            ) : activeView === 'All Notes' ? (
              <div className="notes-list">
                {nodes.filter(node => node.name.toLowerCase().includes(search.toLowerCase())).map(node => (
                  <button className="note-list-item" key={node.id} onClick={() => { setSelectedId(node.id); setActiveView('Note') }}>
                    <span className="list-node-dot" style={{ background: node.color }}/>
                    <span className="list-note-name">{node.name}</span>
                    <span className="list-note-group">{node.group}</span>
                  </button>
                ))}
              </div>
              ) : null}
            </>
          </section>

          {showInspector && activeView === 'Graph' && (
            <aside className="inspector">
              <div className="inspector-header">
                <span>Note details</span>
                <button className="icon-button small" onClick={() => setShowInspector(false)}><X size={15}/></button>
              </div>
              {selectedNode ? (
                <div className="inspector-content">
                  <div className="note-icon" style={{ '--note-color': selectedNode.color } as React.CSSProperties}>
                    <FileText size={21}/>
                  </div>
                  <div className="note-category"><span className="category-dot" style={{ background: selectedNode.color }}/>{selectedNode.group.toUpperCase()}</div>
                  <h2>{selectedNode.name}</h2>
                  <div className="inspector-divider"/>
                  <label className="field-label">Content</label>
                  <RichTextViewer key={selectedNode.id} mediaBase={`/api/workspaces/${workspaceId}/notes/${selectedNode.id}/attachments`} content={selectedNode.content} />
                  <div className="inspector-divider"/>
                  <div className="connection-heading"><span>Connected notes</span><span className="connection-count">{connectionCount}</span></div>
                  <div className="connected-list">
                    {links.map(link => {
                      const sourceId = typeof link.source === 'object' ? (link.source as {id: string}).id : link.source
                      const targetId = typeof link.target === 'object' ? (link.target as {id: string}).id : link.target
                      if (sourceId !== selectedId && targetId !== selectedId) return null
                      const otherId = sourceId === selectedId ? targetId : sourceId
                      const other = nodes.find(node => node.id === otherId)
                      if (!other) return null
                      return (
                        <button className="connected-note" key={`${sourceId}-${targetId}`} onClick={() => setSelectedId(other.id)}>
                          <span className="list-node-dot" style={{ background: other.color }}/>
                          <span>{other.name}</span>
                          <span className="connection-arrow">↗</span>
                        </button>
                      )
                    })}
                  </div>
                  <button className="add-connection" disabled title="Note creation will be enabled in a later stage"><Plus size={14}/> Create connected note</button>
                </div>
              ) : (
                <div className="empty-inspector"><BookOpen size={28}/><p>Select a node to explore its note.</p></div>
              )}
            </aside>
          )}
        </div>

          </>
        )}
      </main>

      {showConnect && (
        <div className="modal-backdrop" onClick={() => setShowConnect(false)}>
          <div className="create-modal connect-modal" onClick={event => event.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <span className="eyebrow">
                  {connectionMode === 'connect' ? 'EXPAND YOUR NETWORK' : 'MANAGE CONNECTIONS'}
                </span>
                <h2>{connectionMode === 'connect' ? 'Connect a note' : 'Disconnect a note'}</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setShowConnect(false)}>
                <X size={18} />
              </button>
            </div>

            <input
              autoFocus
              value={connectionSearch}
              onChange={event => setConnectionSearch(event.target.value)}
              placeholder="Search your notes..."
            />

            {saveStatus === 'error' && saveError && (
              <p className="modal-hint" role="alert">{saveError}</p>
            )}

            <div className="connect-note-results">
              {nodes
                .filter(node =>
                  node.id !== selectedId &&
                  isConnectedToSelected(node.id) === (connectionMode === 'disconnect') &&
                  node.name.toLowerCase().includes(connectionSearch.trim().toLowerCase())
                )
                .map(node => (
                  <button
                    type="button"
                    className="connect-note-result"
                    key={node.id}
                    onClick={() => {
                      toggleConnection(node.id)
                    }}
                  >
                    <span className="list-node-dot" style={{ background: node.color }} />
                    <span className="connect-note-details">
                      <span>{node.name}</span>
                      <small>{node.group}</small>
                    </span>
                    <span className="connect-note-action">
                      {connectionMode === 'connect' ? 'Connect' : 'Disconnect'}
                    </span>
                  </button>
                ))}
              {nodes.filter(node =>
                node.id !== selectedId &&
                isConnectedToSelected(node.id) === (connectionMode === 'disconnect') &&
                node.name.toLowerCase().includes(connectionSearch.trim().toLowerCase())
              ).length === 0 && (
                <p className="modal-hint">
                  {connectionMode === 'connect'
                    ? 'All notes are already connected or no matching notes were found.'
                    : 'No connected notes match your search.'}
                </p>
              )}
            </div>
            <p className="modal-hint">
              {connectionMode === 'connect'
                ? 'Select a note to create a connection. Changes save automatically.'
                : 'Select a note to remove its connection. Changes save automatically.'}
            </p>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="modal-backdrop" onClick={closeCreateNote}>
          <form className="create-modal" onSubmit={event => { event.preventDefault(); createNote() }} onClick={event => event.stopPropagation()}>
            <div className="modal-heading"><div><span className="eyebrow">EXPAND YOUR NETWORK</span><h2>{createInCollection?'New note in '+createInCollection.name:'Create a note'}</h2></div><button type="button" className="icon-button" onClick={closeCreateNote}><X size={18}/></button></div>
            <label className="field-label" htmlFor="note-title">NOTE TITLE</label>
            <input id="note-title" required maxLength={500} disabled={creatingNote} autoFocus value={newTitle} onChange={event => setNewTitle(event.target.value)} placeholder="What are you thinking about?" />
            <label className="field-label" htmlFor="note-folder" style={{ display: 'block', marginTop: 18 }}>SAVE IN FOLDER</label>
            <select id="note-folder" disabled={creatingNote} value={newNoteFolder} onChange={event => setNewNoteFolder(event.target.value)}>
              <option value="">No folder</option>
              {folders.filter(folder => folder.id !== null).map(folder => <option key={folder.id} value={folder.id ?? ""}>{folder.name}</option>)}
            </select>
            <p className="modal-hint">You can connect this note to other notes after creating it.</p>
            {saveStatus==='error'&&saveError&&<p role="alert">{saveError}</p>}
            <button className="primary-button modal-submit" type="submit" disabled={creatingNote}><Plus size={16}/> {creatingNote?'Creating…':'Create note'}</button>
          </form>
        </div>
      )}

      {editingFolder && (
        <div className="modal-backdrop" onClick={() => setEditingFolder(null)}>
          <form
            className="create-modal"
            onSubmit={event => { event.preventDefault(); updateFolder() }}
            onClick={event => event.stopPropagation()}
          >
            <div className="modal-heading">
              <div><span className="eyebrow">ORGANIZE YOUR NETWORK</span><h2>Edit folder</h2></div>
              <button type="button" className="icon-button" onClick={() => setEditingFolder(null)}><X size={18}/></button>
            </div>
            <label className="field-label" htmlFor="edit-folder-name">FOLDER NAME</label>
            <input
              id="edit-folder-name"
              autoFocus
              required
              maxLength={200}
              value={editFolderName}
              onChange={event => setEditFolderName(event.target.value)}
              placeholder="Folder name"
            />
            <label className="field-label" htmlFor="edit-folder-color" style={{ display: 'block', marginTop: 18 }}>FOLDER COLOR</label>
            <div className="folder-color-control">
              <input id="edit-folder-color" type="color" value={/^#[0-9A-Fa-f]{6}$/.test(editFolderColor) ? editFolderColor : '#83def4'} onChange={event => setEditFolderColor(event.target.value)} />
              <input aria-label="Folder HEX color" required value={editFolderColor} onChange={event => setEditFolderColor(event.target.value)} pattern="^#[0-9A-Fa-f]{6}$" />
            </div>
            <p className="modal-hint">Notes in this folder will inherit its color in the knowledge graph.</p>
            {editFolderError && <p className="folder-edit-error" role="alert">{editFolderError}</p>}
            <button className="primary-button modal-submit" type="submit"><Folder size={16}/> Save changes</button>
          </form>
        </div>
      )}

      {showCreateFolder && (
        <div className="modal-backdrop" onClick={() => setShowCreateFolder(false)}>
          <form className="create-modal" onSubmit={event => { event.preventDefault(); createFolder() }} onClick={event => event.stopPropagation()}>
            <div className="modal-heading">
              <div><span className="eyebrow">ORGANIZE YOUR NETWORK</span><h2>Create a folder</h2></div>
              <button type="button" className="icon-button" onClick={() => setShowCreateFolder(false)}><X size={18}/></button>
            </div>
            <label className="field-label" htmlFor="folder-name">FOLDER NAME</label>
            <input id="folder-name" autoFocus value={newFolderName} onChange={event => setNewFolderName(event.target.value)} placeholder="e.g. Research, Projects, Personal" />
            <label className="field-label" htmlFor="folder-color" style={{ display: 'block', marginTop: 18 }}>FOLDER COLOR</label>
            <div className="folder-color-control">
              <input id="folder-color" type="color" value={newFolderColor} onChange={event => setNewFolderColor(event.target.value)} />
              <input aria-label="Folder HEX color" value={newFolderColor} onChange={event => setNewFolderColor(event.target.value)} pattern="^#[0-9A-Fa-f]{6}$" />
            </div>
            <p className="modal-hint">Notes in this folder will inherit its color in the knowledge graph.</p>
            <button className="primary-button modal-submit" type="submit"><Folder size={16}/> Create folder</button>
          </form>
        </div>
      )}
    </div>
    {switchingWorkspace && <div className="workspace-switch-notice" role="status">
      {transitionMessage}
    </div>}
    {!switchingWorkspace && workspaceSwitchError && <div className="workspace-switch-notice" role="alert">
      <span>{workspaceSwitchError}</span>
      <button type="button" className="workspace-switch-dismiss" aria-label="Dismiss message" onClick={() => setWorkspaceSwitchError('')}><X size={16} /></button>
    </div>}
    </>
  )
}

export default App

function GraphMark({size}:{size:number}){
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none">
    <path d="M4 6 12 11 19 4M12 11 20 18M12 11 6 20 4 6" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" opacity=".8"/>
    <g fill="var(--graph-mint)"><circle cx="4" cy="6" r="2.45"/><circle cx="12" cy="11" r="3"/></g>
    <g fill="var(--graph-lilac)"><circle cx="19" cy="4" r="2.15"/><circle cx="20" cy="18" r="2.35"/><circle cx="6" cy="20" r="2.1"/></g>
  </svg>
}
