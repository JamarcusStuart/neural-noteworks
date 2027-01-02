import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, LoaderCircle, Plus, Search, Trash2, X } from 'lucide-react'

export type WorkspaceSummary = { id: string; name: string }

type Props = {
  current: WorkspaceSummary
  disabled: boolean
  triggerRef?: RefObject<HTMLButtonElement | null>
  load: (signal: AbortSignal) => Promise<WorkspaceSummary[]>
  onChoose: (workspace: WorkspaceSummary) => void
  onCreate: (name: string) => void
  onDelete: (workspace: WorkspaceSummary) => void
}

export default function WorkspacePicker({ current, disabled, triggerRef, load, onChoose, onCreate, onDelete }: Props) {
  const id = useId()
  const fallbackTrigger = useRef<HTMLButtonElement>(null)
  const trigger = triggerRef ?? fallbackTrigger
  const panel = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<WorkspaceSummary[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [position, setPosition] = useState({ left: 8, top: 8, width: 260, maxHeight: 360 })

  function close(restoreFocus = false) {
    setOpen(false)
    setCreating(false)
    setName('')
    if (restoreFocus) trigger.current?.focus()
  }
  function toggle() {
    if (open) { close(true); return }
    setQuery('')
    setError('')
    setLoading(true)
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void load(controller.signal).then(result => {
      if (!controller.signal.aborted) setItems(result)
    }).catch(cause => {
      if (!controller.signal.aborted) {
        setItems([])
        setError(cause instanceof Error ? cause.message : 'Could not load workspaces.')
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [open, load, retry])

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect()
      if (!rect) return
      const width = Math.min(Math.max(224, rect.width), 280, window.innerWidth - 16)
      const top = Math.min(rect.bottom + 8, Math.max(8, window.innerHeight - 224))
      setPosition({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        top, width, maxHeight: Math.min(360, window.innerHeight - top - 8),
      })
    }
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node &&
          !trigger.current?.contains(event.target) && !panel.current?.contains(event.target)) {
        setOpen(false)
        setCreating(false)
        setName('')
      }
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      setCreating(false)
      setName('')
      trigger.current?.focus()
    }
    place()
    // Avoid opening the software keyboard on touch devices.
    if (window.matchMedia('(pointer: fine)').matches) search.current?.focus({ preventScroll: true })
    window.addEventListener('resize', place)
    const reposition = (event: Event) => {
      if (!(event.target instanceof Node) || !panel.current?.contains(event.target)) place()
    }
    window.addEventListener('scroll', reposition, true)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', reposition, true)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  useEffect(() => {
    if (creating) nameField.current?.focus()
  }, [creating])

  const visible = items
    .filter(item => item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => Number(b.id === current.id) - Number(a.id === current.id) ||
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))

  const select = (item: WorkspaceSummary) => {
    close(true)
    if (item.id !== current.id) onChoose(item)
  }

  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    close(true)
    onCreate(trimmed)
  }

  return <>
    <button ref={trigger} type="button" className="workspace-select nn-workspace-trigger"
      onClick={toggle} disabled={disabled} aria-label={`Switch workspace (current: ${current.name})`}
      aria-expanded={open} aria-controls={open ? id : undefined} aria-haspopup="dialog" title="Switch workspace">
      <div className="workspace-avatar">{current.name.trim().charAt(0).toUpperCase() || 'N'}</div>
      <div className="workspace-info">
        <strong>{current.name}</strong>
        <span>Switch workspace</span>
      </div>
      <ChevronDown size={15} className={open ? 'nn-chevron open' : 'nn-chevron'} />
    </button>
    {open && createPortal(
      <div id={id} ref={panel} className="nn-workspace-menu" role="dialog" aria-label="Switch workspace" style={position}>
        <div className="nn-workspace-header">
          <div><strong>Workspaces</strong><span>{loading ? 'Loading…' : `${items.length} workspace${items.length === 1 ? '' : 's'}`}</span></div>
          <button type="button" className="nn-menu-icon" onClick={() => close(true)} aria-label="Close workspace menu"><X size={17}/></button>
        </div>
        <label className="nn-workspace-search">
          <Search size={15}/>
          <input ref={search} aria-label="Search workspaces" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search workspaces…" autoComplete="off"
            onKeyDown={event => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                panel.current?.querySelector<HTMLButtonElement>('.nn-workspace-option')?.focus()
              }
            }}/>
          {query && <button type="button" className="nn-menu-icon" onClick={() => { setQuery(''); search.current?.focus() }} aria-label="Clear search"><X size={14}/></button>}
        </label>
        <div className="nn-workspace-list" aria-busy={loading}>
          {loading ? <div className="nn-workspace-status"><LoaderCircle className="nn-spin" size={16}/> Loading workspaces…</div> :
            error ? <div className="nn-workspace-status" role="alert">{error}<button type="button" onClick={() => setRetry(value => value + 1)}>Try again</button></div> :
            visible.length === 0 ? <div className="nn-workspace-status">No matching workspaces.</div> :
            visible.map(item => {
              const isCurrent = item.id === current.id
              return <div className="nn-workspace-row" key={item.id}><button type="button" className={`nn-workspace-option${isCurrent ? ' current' : ''}`}
                onClick={() => select(item)} aria-current={isCurrent ? 'true' : undefined}
                title={item.name} onKeyDown={event => {
                  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
                  event.preventDefault()
                  const row=event.currentTarget.parentElement
                  const next = event.key === 'ArrowDown' ? row?.nextElementSibling : row?.previousElementSibling
                  const nextButton=next?.querySelector<HTMLButtonElement>('.nn-workspace-option')
                  if (nextButton) nextButton.focus()
                  else if (event.key === 'ArrowUp') search.current?.focus()
                }}>
                <span className="nn-workspace-option-text"><strong>{item.name}</strong></span>
                {isCurrent && <Check className="nn-workspace-check" size={17}/>}
              </button>
              <button type="button" className="nn-workspace-delete" aria-label={`Delete ${item.name}`} title={`Delete ${item.name}`} disabled={disabled}
                onClick={()=>{close(true);onDelete(item)}}><Trash2 size={15}/></button>
              </div>
            })}
        </div>
        <div className="nn-workspace-footer">
          {creating ? <form onSubmit={create} className="nn-create-workspace-form">
            <label htmlFor={id + '-name'}>Workspace name</label>
            <input id={id + '-name'} ref={nameField} value={name} onChange={event => setName(event.target.value)} maxLength={100} required placeholder="e.g. Semester 2"/>
            <div><button type="button" onClick={() => { setCreating(false); setName('') }}>Cancel</button><button type="submit" disabled={!name.trim()} className="nn-create-confirm">Create</button></div>
          </form> : <button className="nn-create-workspace" type="button" onClick={() => setCreating(true)}><Plus size={17}/> Create workspace</button>}
        </div>
      </div>, document.body)}
  </>
}
