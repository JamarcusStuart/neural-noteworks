import {useDesktop} from './DesktopStorage'
import {PhotoDialog,type Profile} from './Profile'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Camera, Trash2, ArrowLeftRight, LogOut, MoreHorizontal, Settings, ShieldCheck, UserRound, X } from 'lucide-react'

export type AccountIdentity = { email: string | null; name: string | null; authenticated: boolean | null }

type Props = {
  profile: Profile
  identity: AccountIdentity
  workspace: string
  disabled: boolean
  variant?: 'top' | 'sidebar'
  onSettings: () => void
  onWorkspaces: () => void
  onSignOut: () => void
}

export default function AccountMenu({ profile, identity, workspace, disabled, variant = 'top', onSettings, onWorkspaces, onSignOut }: Props) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const desktop=useDesktop()
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ left: 8, top: 8, width: 296, maxHeight: 400 })
  const displayName = identity.name || identity.email || 'Your account'
  const initials = (identity.name?.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('') ||
    identity.email?.charAt(0) || '').toUpperCase()
  const [mode,change]=useState<'edit'|'remove'|null>(null)
  const picture=profile.picture
  const avatar = picture?.photo ? <img className="profile-pic" src={'data:image/webp;base64,'+picture.photo} alt=""/> : initials || <UserRound size={16}/>

  function close(restoreFocus = false) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus()
  }

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect()
      if (!rect) return
      const width = Math.min(304, window.innerWidth - 16)
      const left = Math.max(8, Math.min(variant === 'top' ? rect.right - width : rect.left, window.innerWidth - width - 8))
      const below = window.innerHeight - rect.bottom - 16
      const above = rect.top - 16
      const openAbove = below < 265 && above > below
      const maxHeight = Math.min(420, Math.max(80, openAbove ? above : below))
      const height = Math.min(panel.current?.scrollHeight ?? 286, maxHeight)
      const top = openAbove ? Math.max(8, rect.top - height - 8) : Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - 8 - height))
      setPosition({ left, top, width, maxHeight })
    }
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !panel.current?.contains(event.target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      trigger.current?.focus()
    }
    const reposition = (event: Event) => {
      if (!(event.target instanceof Node) || !panel.current?.contains(event.target)) place()
    }
    place()
    panel.current?.querySelector<HTMLButtonElement>('.nn-account-action')?.focus({ preventScroll: true })
    window.addEventListener('resize', place)
    window.addEventListener('scroll', reposition, true)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', reposition, true)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open, variant])

  function action(callback: () => void) {
    close(true)
    callback()
  }

  return <>
    <button type="button" ref={trigger} className={variant === 'sidebar' ? 'user-profile nn-account-sidebar' : 'avatar-small nn-account-trigger'}
      aria-label="Open account menu" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? id : undefined} title={identity.email || 'Account menu'}
      disabled={disabled} onClick={() => open ? close(true) : setOpen(true)}>
      {variant === 'sidebar' ? <>
        <span className="user-avatar">{avatar}</span>
        <span className="user-info"><strong>{displayName}</strong><span>Account</span></span>
        <MoreHorizontal size={18}/>
      </> : avatar}
    </button>
    {mode&&picture&&createPortal(<PhotoDialog key={picture.id} owner={picture.id} remove={mode==='remove'} done={()=>{change(null);trigger.current?.focus()}}/>,document.body)}
    {open && createPortal(
      <div id={id} ref={panel} role="dialog" aria-label="Your account" className="nn-account-menu" style={position}>
        <div className="nn-account-header">
          <div className="nn-account-avatar">{avatar}</div>
          <div className="nn-account-identity">
            <strong title={displayName}>{displayName}</strong>
            {identity.name && identity.email ? <span title={identity.email}>{identity.email}</span> :
              <span>{identity.authenticated === true ? 'Signed in' : identity.authenticated === false ? 'Session expired' : 'Account details unavailable'}</span>}
          </div>
          <button type="button" className="nn-account-close" aria-label="Close account menu" onClick={() => close(true)}><X size={16}/></button>
        </div>
        <div className="nn-account-workspace">
          <ShieldCheck size={16}/>
          <div><span>Current workspace</span><strong title={workspace}>{workspace}</strong></div>
        </div>
        <div className="nn-account-actions">
          {picture ? <>
            <button type="button" className="nn-account-action" onClick={()=>action(()=>change('edit'))}><Camera size={17}/><span>Change profile picture</span></button>
            {picture.photo&&<button type="button" className="nn-account-action" onClick={()=>action(()=>change('remove'))}><Trash2 size={17}/><span>Remove profile picture</span></button>}
          </> : profile.issue&&<button type="button" className="nn-account-action" onClick={()=>window.dispatchEvent(new Event('photo-refresh'))}>Retry loading profile picture</button>}
          <button type="button" className="nn-account-action" onClick={() => action(onSettings)}><Settings size={17}/><span>Settings &amp; appearance</span></button>
          <button type="button" className="nn-account-action" onClick={() => action(onWorkspaces)}><ArrowLeftRight size={17}/><span>Switch workspace</span></button>
        </div>
        <div className="nn-account-footer">
          <button type="button" className="nn-account-action nn-signout" onClick={() => action(onSignOut)}><LogOut size={17}/><span>{desktop.mode==='local'?'Back to workspaces':'Sign out'}</span></button>
        </div>
      </div>, document.body)}
  </>
}
