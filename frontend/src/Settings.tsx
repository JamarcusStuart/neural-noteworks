import { useEffect, useState } from 'react'
import {
  Palette, Network, FileText, CalendarDays,
  UserRound, SlidersHorizontal, Check, ShieldCheck
} from 'lucide-react'
import './Settings.css'
import Personal from './Personal'
import AdminPanel from './AdminPanel'
import {
  defaults, themes, accents, controls, applyPreferences,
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

export default function SettingsPage({initial,ready:loaded,failed,retry,changed}:{initial:Preferences;ready:boolean;failed:boolean;retry:()=>void;changed:(value:Preferences)=>void}) {
  const preferences=initial
  const [resetting, setResetting] = useState(false)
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
  const saveStatus=failed?'Could not load preferences':!loaded?'Loading account settings…':saving?'Saving…':error||'Account preferences synced'
  function update(key:keyof Preferences,value:string) {
    if (value !== initial[key]) void save({...initial,[key]:value})
  }
  async function save(next:Preferences) {
    if(!ready)return
    setResetting(false)
    setSaving(true)
    setError('')
    changed(next)
    applyPreferences(next)
    try {await preferencesRequest('PUT',next)}
    catch {
      changed(initial)
      applyPreferences(initial)
      setError('Save failed. Previous settings restored. Please try again.')
    } finally {setSaving(false)}
  }

  const sections = [
    { name: 'Account', icon: UserRound },
    { name: 'Appearance', icon: Palette },
    { name: 'Graph', icon: Network },
    { name: 'Editor', icon: FileText },
    { name: 'Calendar', icon: CalendarDays },
    { name: 'General', icon: SlidersHorizontal },
    ...(adminAllowed ? [{ name: 'Administration', icon: ShieldCheck }] : []),
  ]

  const fields = Object.keys(controls[section] ?? {}) as (keyof Preferences)[]
  if (section === 'Appearance') fields.push('theme','accent')
  function resetSection() {
    const next = {...initial}
    for (const field of fields) next[field] = defaults[field]
    void save(next)
  }
  return (
    <div className="settings-page">
      <header className="settings-heading">
        <div>

          <h1>Settings</h1>

          <p className="settings-save-status" data-error={!!error || failed} role="status" aria-live="polite">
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
                aria-current={section===item.name ? 'page' : undefined}
                onClick={() => { setResetting(false); setSection(item.name) }}
              >
                <Icon size={15} />
                <span>{item.name}</span>
              </button>
            )
          })}
        </nav>

        <div className="settings-content" aria-busy={!ready}>
          {section === 'Account' ? <Personal /> : section === 'Administration' && adminAllowed ? <AdminPanel /> : (
            <>
              <div className="pref-title">
                <h2>{section}</h2>
                {resetting ? <div className="reset-actions">
                  Reset {section.toLowerCase()}?
                  <button disabled={!ready} onClick={resetSection}>Confirm</button>
                  <button onClick={()=>setResetting(false)}>Cancel</button>
                </div> : <button disabled={!ready || fields.every(k=>preferences[k]===defaults[k])}
                  onClick={()=>setResetting(true)}>Reset section</button>}
              </div>
              {section === 'Appearance' && <>
                <div className="palette-grid" role="group" aria-label="Theme">
                  {[...Object.keys(themes),'System'].map(name=>{
                    const palette=themes[name] ?? themes.Midnight
                    const selected=preferences.theme===name
                    return <button key={name} disabled={!ready} aria-pressed={selected} onClick={()=>update('theme',name)}>
                      <span className="palette-sample" aria-hidden="true" style={{
                        background:name==='System'?'linear-gradient(115deg,#272729 50%,#edf1f6 50%)':palette.bg,
                        color:palette.text
                      }}>
                        <span style={{background:palette.panel}}><i/><i/><i/></span>
                        <b style={{background:accents[preferences.accent]}}/>
                      </span>
                      <span>{name}{selected && <Check size={14}/>}</span>
                    </button>
                  })}
                </div>
                <div className="pref-colors" role="group" aria-label="Accent color">
                  <span>Accent <small>{preferences.accent}</small></span>
                  <div>{Object.entries(accents).map(([name,color])=>
                    <button key={name} aria-label={name} title={name} disabled={!ready}
                      aria-pressed={preferences.accent===name} onClick={()=>update('accent',name)}>
                      <span style={{background:color}}>{preferences.accent===name && <Check size={14}/>}</span>
                    </button>)}</div>
                </div>
              </>}
              <div className="settings-card preference-list">
                {Object.entries(controls[section] ?? {}).map(([key,items])=>{
                  const field=key as keyof Preferences
                  return <div className="preference-row" key={key}>
                    <strong>{items[0]}<small>{help[field]}</small></strong>
                    <div className="settings-segment" role="group" aria-label={items[0]}>
                      {items.slice(1).map(item=><button key={item} disabled={!ready} className={preferences[field]===item?'selected':''} aria-pressed={preferences[field]===item} onClick={()=>update(field,item)}>{item}</button>)}
                    </div>
                  </div>
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

const help: Partial<Record<keyof Preferences,string>> = {
  density: 'Adjust row spacing in navigation, lists and settings.',
  fontSize: 'Scale labels and menus without changing your notes.',
  contrast: 'Strengthen dividers and secondary text.',
  sidebar: 'Applies on screens wider than 980 pixels.',
  guides: 'Show the nesting lines beside notes in folders.',
  labelSize: 'Applies to the workspace graph and Atlas.',
  size: 'Scale the circles in both graphs.',
  labels: 'Atlas workspace names remain visible.',
  particles: 'Reduced motion takes priority over this setting.',
  measure: 'Set the width of the writing area on larger screens.',
  readingSize: 'Applies to text without an explicit size.',
  font: 'Keep the original font on formatted text.',
  spacing: 'Set the default distance between lines.',
  spell: 'Uses the languages installed in your browser.',
  week: 'Choose the first column in week and month views.',
  clock: 'Change time labels on the calendar grid.',
  duration: 'Set the initial length for new events.',
  view: 'Choose the view used when opening Calendar.',
  startup: 'Applies the next time you enter a workspace.',
  motion: 'System follows your device’s motion preference.',
}
