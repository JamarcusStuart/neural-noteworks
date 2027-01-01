import { useEffect, useState } from 'react'
import {
  Palette, Network, FileText, CalendarDays,
  UserRound, SlidersHorizontal, Check, ShieldCheck
} from 'lucide-react'
import './Settings.css'
import Personal from './Personal'
import DesktopStorage,{useDesktop} from './DesktopStorage'
import {HardDrive} from 'lucide-react'
import AdminPanel from './AdminPanel'
import {
  themes, accents, controls, applyPreferences,
  type Preferences
} from './theme'

async function preferencesRequest<T>(
  method: 'GET' | 'PUT',
  preferences?: Preferences
): Promise<T> {
  const response = await fetch('/api/preferences', {
    method,
    credentials: 'include',
    ...(preferences ? {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(preferences)
    } : {})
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

export default function SettingsPage({initial,ready:loaded,failed,retry,changed,prepareStorage}:{initial:Preferences;ready:boolean;failed:boolean;retry:()=>void;changed:(value:Preferences)=>void;prepareStorage:()=>Promise<boolean>}) {
  const desktop=useDesktop()
  const preferences=initial
  const [section, setSection] = useState('Appearance')
  const [adminAllowed, setAdminAllowed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/admin/access', { credentials: 'include', cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.json() : { allowed: false })
      .then(result => { if (!controller.signal.aborted) setAdminAllowed(result.allowed === true) })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const ready=loaded&&!saving
  const saveStatus=failed?'Could not load preferences':!loaded?'Loading account settings…':saving?'Saving…':error||(desktop.mode==='local'?'Preferences saved on this device':'Account preferences synced')
  async function update(key:keyof Preferences,value:string) {
    if(!ready)return
    const next={...initial,[key]:value}
    setSaving(true)
    setError('')
    changed(next)
    applyPreferences(next)
    try {await preferencesRequest('PUT',next)}
    catch {
      changed(initial)
      applyPreferences(initial)
      setError('Save failed. Previous settings restored. Reopen Settings to retry.')
    } finally {setSaving(false)}
  }

  const sections = [
    { name: 'Storage & sync', icon: HardDrive },
    { name: 'Account', icon: UserRound },
    { name: 'Appearance', icon: Palette },
    { name: 'Graph', icon: Network },
    { name: 'Editor', icon: FileText },
    { name: 'Calendar', icon: CalendarDays },
    { name: 'General', icon: SlidersHorizontal },
    ...(adminAllowed ? [{ name: 'Administration', icon: ShieldCheck }] : []),
  ]

  return (
    <div className="settings-page">
      <header className="settings-heading">
        <div>
          <span className="settings-eyebrow">ACCOUNT PREFERENCES</span>
          <h1>Settings</h1>
          <p>Customize Neural Noteworks across your workspaces.</p>
          <p className="settings-save-status" role="status" aria-live="polite">
            {saveStatus} {failed && <button onClick={retry}>Retry</button>}
          </p>
        </div>
      </header>

      <div className="settings-layout">
        <nav className="settings-nav">
          <span className="settings-nav-label">PREFERENCES</span>
          {sections.map(item => {
            const Icon = item.icon
            return (
              <button
                key={item.name}
                className={`settings-nav-item ${section === item.name ? 'active' : ''}`}
                onClick={() => setSection(item.name)}
              >
                <Icon size={15} />
                <span>{item.name}</span>
              </button>
            )
          })}
          <a className="settings-nav-item" href="/legal-v1.html" target="_blank" rel="noopener noreferrer">
            <ShieldCheck size={15} /> Privacy &amp; legal ↗
          </a>
        </nav>

        <div className="settings-content" aria-busy={!ready}>
          {section === 'Storage & sync' ? <DesktopStorage prepare={prepareStorage}/> : section === 'Account' ? <Personal /> : section === 'Administration' && adminAllowed ? <AdminPanel /> : section === 'Appearance' ? (
            <>
              <div className="settings-section-heading">
                <h2>Appearance</h2>
                <p>Choose the visual style of your workspace.</p>
              </div>

              <section className="settings-card">
                <h3>Theme</h3>
                <p className="settings-description">Select a base color scheme.</p>
                <div className="settings-choice-grid">
                  {Object.entries(themes).map(([name, theme]) => (
                    <button
                      key={name}
                      disabled={!ready}
                      className={`theme-choice ${preferences.theme === name ? 'selected' : ''}`}
                      onClick={() => update('theme', name)}
                    >
                      <span className="theme-preview" style={{ background: theme.bg, borderColor: theme.panel }}>
                        <span style={{ background: theme.panel }} />
                        <span style={{ background: accents[preferences.accent] }} />
                      </span>
                      <span>{name}</span>
                      {preferences.theme === name && <Check size={14} />}
                    </button>
                  ))}
                </div>
              </section>

              <section className="settings-card">
                <h3>Accent color</h3>
                <p className="settings-description">Choose the highlight color used throughout the interface.</p>
                <div className="accent-options">
                  {Object.entries(accents).map(([name, color]) => (
                    <button
                      key={name}
                      disabled={!ready}
                      className={`accent-choice ${preferences.accent === name ? 'selected' : ''}`}
                      onClick={() => update('accent', name)}
                      title={name}
                      aria-label={`${name} accent`}
                    >
                      <span style={{ background: color }} />
                      {name}
                      {preferences.accent === name && <Check size={13} />}
                    </button>
                  ))}
                </div>
              </section>

              <section className="settings-card">
                <h3>Interface density</h3>
                <p className="settings-description">Control the spacing of interface elements.</p>
                <div className="settings-segment">
                  {['Compact', 'Comfortable', 'Spacious'].map(value => (
                    <button
                      key={value}
                      disabled={!ready}
                      className={preferences.density === value ? 'selected' : ''}
                      onClick={() => update('density', value)}
                    >{value}</button>
                  ))}
                </div>
              </section>

              <section className="settings-card">
                <h3>Font size</h3>
                <p className="settings-description">Adjust the overall interface text scale.</p>
                <div className="settings-segment">
                  {['Small', 'Default', 'Large'].map(value => (
                    <button
                      key={value}
                      disabled={!ready}
                      className={preferences.fontSize === value ? 'selected' : ''}
                      onClick={() => update('fontSize', value)}
                    >{value}</button>
                  ))}
                </div>
              </section>
            </>
          ) : (
            <>
              <div className="settings-section-heading"><h2>{section}</h2></div>
              <div className="settings-card preference-list">
                {Object.entries(controls[section] ?? {}).map(([key,items])=>{
                  const field=key as keyof Preferences
                  return <div className="preference-row" key={key}>
                    <strong>{items[0]}</strong>
                    <div className="settings-segment" role="group" aria-label={items[0]}>
                      {items.slice(1).map(item=><button key={item} disabled={!ready} className={preferences[field]===item?'selected':''} aria-pressed={preferences[field]===item} onClick={()=>update(field,item)}>{item}</button>)}
                    </div>
                  </div>
                })}
              </div>
              <p className="pref-hint">{section==='Graph'?'Applies to the workspace graph and Atlas. Workspace names stay visible.':section==='Calendar'?'Events are saved per workspace and keep the same clock time across devices.':section==='Editor'?'Reading defaults apply to unformatted text. Explicit formatting is preserved.':'The opening view applies the next time you enter a workspace.'}</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
