import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Users, HardDrive, Archive, Plug, ShieldCheck, Activity, Plus, Search, RefreshCw, ChevronLeft, ChevronRight, X, KeyRound } from 'lucide-react'
import './AdminPanel.css'

type Account = { id: string; email: string; role: string; disabled: boolean; created_at: string; last_seen: string | null; is_self: boolean }
type Overview = { accounts: number; activeAccounts: number; admins: number; sessions: number; databaseBytes: number; backup: { verifiedAt: string; bytes: number } | null; volume: { total: number; available: number; used: number } | null; broker: string; storageConfigured: boolean; uptimeSeconds: number }
type Event = { id: string; action: string; actor: string; target: string; occurred_at: string }
type Action = 'promote' | 'demote' | 'disable' | 'enable' | 'reset' | 'revoke'
type Dialog = { action: 'create' } | { action: Action; account: Account }
const actions: Record<Action, string> = { promote: 'Make administrator', demote: 'Remove admin role', disable: 'Disable account', enable: 'Enable account', reset: 'Reset password', revoke: 'Sign out all sessions' }
const auditLabels: Record<string,string> = { create: 'Created account', promote: 'Granted admin role', demote: 'Removed admin role', disable: 'Disabled account', enable: 'Enabled account', reset: 'Reset password', revoke: 'Revoked sessions', bootstrap: 'Assigned first admin' }
const tabs = [{ name: 'Accounts', icon: Users }, { name: 'Storage', icon: HardDrive }, { name: 'Backups', icon: Archive }, { name: 'Integrations', icon: Plug }, { name: 'Activity', icon: Activity }] as const
type Tab = typeof tabs[number]['name']
async function request<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api/admin/' + path, { credentials: 'include', cache: 'no-store', ...(signal ? { signal } : {}), ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Request failed')
  return data as T
}
function bytes(n: number) {
  if (!Number.isFinite(n) || n < 0) return 'Unavailable'
  const units = ['B','KiB','MiB','GiB','TiB']
  const i = n === 0 ? 0 : Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  return (n / 1024 ** i).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' ' + units[i]
}
const date = (value: string | null) => value ? new Date(value).toLocaleString() : 'No current session'
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Request failed'

export default function AdminPanel() {
  const [tab, setTab] = useState<Tab>('Accounts')
  const [overview, setOverview] = useState<Overview | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [events, setEvents] = useState<Event[]>([])
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [more, setMore] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [dialogError, setDialogError] = useState('')
  const [busy, setBusy] = useState(false)
  const modalRef = useRef<HTMLFormElement>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError('')
    const timer = window.setTimeout(async () => {
      try {
        const info = await request<Overview>('overview', undefined, controller.signal)
        if (controller.signal.aborted) return
        setOverview(info)
        if (tab === 'Accounts') {
          const result = await request<{ accounts: Account[]; more: boolean }>('accounts?' + new URLSearchParams({ search, offset: String(offset) }), undefined, controller.signal)
          if (!controller.signal.aborted) { setAccounts(result.accounts); setMore(result.more) }
        } else if (tab === 'Activity') {
          const result = await request<{ events: Event[] }>('audit', undefined, controller.signal)
          if (!controller.signal.aborted) setEvents(result.events)
        }
      } catch (e) { if (!controller.signal.aborted) { setError(errorText(e)); setOverview(null); setAccounts([]); setEvents([]); setMore(false) } }
      finally { if (!controller.signal.aborted) setLoading(false) }
    }, tab === 'Accounts' ? 180 : 0)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [tab, search, offset, refresh])

  function open(next: Dialog) {
    previouslyFocused.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEmail(''); setPassword(''); setDialogError(''); setNotice(''); setDialog(next)
  }
  function close() { if (!busy) { setDialog(null); setPassword(''); setEmail(''); setDialogError('') } }
  useEffect(() => {
    if (!dialog) return
    const modal = modalRef.current
    if (!modal?.contains(document.activeElement)) modal?.querySelector<HTMLElement>('button')?.focus()
    return () => { previouslyFocused.current?.focus() }
  }, [dialog])
  useEffect(() => {
    if (!dialog) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) { setDialog(null); setPassword(''); setEmail(''); setDialogError('') }
      if (e.key === 'Tab') {
        const items = [...(modalRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? [])]
        const first = items[0], last = items[items.length - 1]
        if (!first || !last) { e.preventDefault(); return }
        if (!modalRef.current?.contains(document.activeElement) || (e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last)) {
          e.preventDefault(); (e.shiftKey ? last : first).focus()
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [dialog, busy])
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!dialog || busy) return
    setBusy(true); setDialogError('')
    try {
      const data = dialog.action === 'create' ? { action: 'create', email, password } : { action: dialog.action, id: dialog.account.id, ...(dialog.action === 'reset' ? { password } : {}) }
      await request('accounts', data)
      setNotice(dialog.action === 'create' ? 'Account created.' : 'Account updated.')
      setDialog(null); setPassword(''); setEmail(''); setRefresh(n => n + 1)
    } catch (e) { setDialogError(errorText(e)) }
    finally { setBusy(false) }
  }
  return <div className="admin-panel">
    <div className="admin-heading"><div><h2><ShieldCheck size={21}/> Administration</h2><p>Manage accounts and monitor your server.</p></div><button className="admin-button" onClick={() => setRefresh(n => n + 1)} disabled={loading} title="Refresh"><RefreshCw size={15}/> Refresh</button></div>
    <div className="admin-tabs" aria-label="Administration sections">{tabs.map(({name,icon:Icon}) => <button key={name} aria-pressed={tab === name} className={tab === name ? 'active' : ''} onClick={() => { setTab(name); setNotice('') }}><Icon size={16}/>{name}</button>)}</div>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {notice && <p className="admin-notice" role="status">{notice}</p>}
    {loading && <p className="admin-loading" role="status">Loading…</p>}
    {overview && !error && <div className="admin-body" aria-busy={loading}>
      {tab === 'Accounts' && <>
        <div className="admin-metrics">
          {[['Accounts',overview.accounts],['Active',overview.activeAccounts],['Administrators',overview.admins],['Live sessions',overview.sessions]].map(([label,value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
        </div>
        <div className="admin-section-title"><h3>Users</h3><button className="admin-button primary" onClick={() => open({ action: 'create' })}><Plus size={16}/> Create account</button></div>
        <label className="admin-search"><Search size={15}/><input aria-label="Search accounts" placeholder="Search email addresses" value={search} maxLength={254} onChange={e => { setSearch(e.target.value); setOffset(0) }}/></label>
        <div className="admin-table-wrap"><table><thead><tr><th>Account</th><th>Role</th><th>Status</th><th>Last session activity</th><th>Actions</th></tr></thead><tbody>
          {!loading && !accounts.length && <tr><td colSpan={5}>No matching accounts.</td></tr>}
          {accounts.map(account => <tr key={account.id}><td><strong>{account.email}</strong>{account.is_self && <small> · You</small>}</td><td><span className={'admin-role ' + (account.role === 'admin' ? 'elevated' : '')}>{account.role === 'admin' ? 'Admin' : 'Member'}</span></td><td><span className={'admin-status ' + (account.disabled ? 'off' : '')}>{account.disabled ? 'Disabled' : 'Active'}</span></td><td>{date(account.last_seen)}</td><td>{account.is_self ? <small>Current account</small> : <select aria-label={'Manage ' + account.email} className="admin-action" value="" disabled={loading || busy} onChange={e => { if (e.target.value) open({ action: e.target.value as Action, account }) }}><option value="">Manage…</option><option value={account.disabled ? 'enable' : 'disable'}>{account.disabled ? actions.enable : actions.disable}</option>{(!account.disabled || account.role === 'admin') && <option value={account.role === 'admin' ? 'demote' : 'promote'}>{account.role === 'admin' ? actions.demote : actions.promote}</option>}<option value="reset">{actions.reset}</option><option value="revoke">{actions.revoke}</option></select>}</td></tr>)}
        </tbody></table></div>
        <div className="admin-pagination"><span>{accounts.length ? `${offset + 1}–${offset + accounts.length}` : '0'} accounts shown</span><button className="admin-button" disabled={!offset || loading} onClick={() => setOffset(n => Math.max(0, n - 100))}><ChevronLeft size={15}/> Previous</button><button className="admin-button" disabled={!more || loading} onClick={() => setOffset(n => n + 100)}>Next <ChevronRight size={15}/></button></div>
      </>}
      {tab === 'Storage' && <>
        <StorageLimits />
        <div className="admin-card"><h3>Attachment filesystem</h3>{overview.volume ? <><div className="admin-volume"><strong>{bytes(overview.volume.available)} available</strong><span>{bytes(overview.volume.total)} capacity</span></div><div className="admin-bar"><i style={{width: Math.min(100, Math.max(0, (overview.volume.used / (overview.volume.total || 1)) * 100)) + '%'}}/></div><div className="admin-volume"><span>{bytes(overview.volume.used)} used</span><span>Shared filesystem</span></div><p>Includes other files on the same mounted volume, not just Neural Noteworks attachments.</p></> : <p>Attachment volume information unavailable.</p>}</div>
        <div className="admin-card"><h3>PostgreSQL database</h3><strong className="admin-big">{bytes(overview.databaseBytes)}</strong><p>Current database size, including tables and indexes. Excludes uploaded media files.</p></div>
      </>}
      {tab === 'Backups' && <>
        <div className="admin-card"><h3>Last database backup recorded</h3>{overview.backup ? <><strong className="admin-big">{date(overview.backup.verifiedAt)}</strong><p>{bytes(overview.backup.bytes)} · Archive catalog checked when created</p></> : <p>No database backup recorded by the admin backup tool.</p>}<p>This is historical verification, not proof that the file still exists or can be fully restored.</p></div>
        <div className="admin-card"><h3>Backup management</h3><p>Backups run on the server. The operations script pauses the test API to capture the database and media together. Run it during a quiet period. Scheduling and recovery are managed on the host.</p><pre>bash ~/Neural-Operations/backup.sh</pre></div>
      </>}
      {tab === 'Integrations' && <>
        <div className="admin-card"><h3>Server services</h3><div className="admin-service"><span>PostgreSQL</span><span className="admin-status">Connected</span></div><div className="admin-service"><span>Attachment storage</span><span>{overview.storageConfigured ? 'Configured' : 'Not configured'}</span></div><div className="admin-service"><span>Image / video processing broker</span><span>{overview.broker}</span></div><div className="admin-service"><span>API uptime</span><span>{Math.floor(overview.uptimeSeconds / 3600)}h {Math.floor(overview.uptimeSeconds % 3600 / 60)}m</span></div><p>Socket availability does not guarantee worker health. Configuration and credentials remain on the host.</p></div>
        <div className="admin-card"><h3>External integrations</h3><p>No external integration controls are installed in this version.</p></div>
      </>}
      {tab === 'Activity' && <><div className="admin-section-title"><h3>Account activity</h3><small>Latest 100 changes</small></div><div className="admin-table-wrap"><table><thead><tr><th>Time</th><th>Action</th><th>Administrator</th><th>Account</th></tr></thead><tbody>{!loading && !events.length && <tr><td colSpan={4}>No changes recorded.</td></tr>}{events.map(event => <tr key={event.id}><td>{date(event.occurred_at)}</td><td>{auditLabels[event.action] ?? event.action}</td><td>{event.actor}</td><td>{event.target}</td></tr>)}</tbody></table></div></>}
    </div>}
    {dialog && <div className="admin-modal-backdrop" onClick={close}><form ref={modalRef} className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="admin-dialog-title" onClick={e => e.stopPropagation()} onSubmit={submit}>
      <div className="admin-modal-heading"><h3 id="admin-dialog-title">{dialog.action === 'create' ? 'Create account' : actions[dialog.action]}</h3><button type="button" className="admin-button" onClick={close} disabled={busy} aria-label="Close"><X size={17}/></button></div>
      {dialog.action === 'create' ? <><p>New accounts start as regular members.</p><label>Email<input autoFocus type="email" autoComplete="off" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)}/></label></> : <p>Apply this action to <strong>{dialog.account.email}</strong>?</p>}
      {(dialog.action === 'create' || dialog.action === 'reset') && <label><span><KeyRound size={14}/> Password</span><input autoFocus={dialog.action === 'reset'} type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)}/><small>12–128 characters. Give the password to the account owner securely.</small></label>}
      {dialog.action === 'disable' && <p>This blocks login and revokes active sessions. Notes and files are retained.</p>}
      {dialog.action === 'promote' && <p>This grants full account administration, including password resets for other users.</p>}
      {dialog.action === 'demote' && <p>This removes administrator permissions and signs the account out.</p>}
      {dialog.action === 'reset' && <p>The previous password and all current sessions will stop working.</p>}
      {dialogError && <p className="admin-error" role="alert">{dialogError}</p>}
      <div className="admin-modal-actions"><button type="button" className="admin-button" onClick={close} disabled={busy}>Cancel</button><button className={'admin-button primary ' + (dialog.action === 'disable' ? 'danger' : '')} type="submit" disabled={busy}>{busy ? 'Working…' : dialog.action === 'create' ? 'Create account' : actions[dialog.action]}</button></div>
    </form></div>}
  </div>
}

type Usage = { accounts: { id: string; email: string; used: number; limit: number | null }[]; pending: number; failed: number }

function StorageLimits() {
  const [report, setReport] = useState<Usage>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(true)
  const [query, setQuery] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    request<Usage>('storage', undefined, controller.signal)
      .then(setReport).catch(error => { if (!controller.signal.aborted) setMessage(errorText(error)) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [])
  async function save(event: FormEvent<HTMLFormElement>, id: string, email: string) {
    event.preventDefault()
    if (busy) return
    const value = String(new FormData(event.currentTarget).get('cap') ?? '').trim()
    setBusy(true)
    setMessage('')
    try {
      setReport(await request<Usage>('storage', { id, limit: value === '' ? null : Number(value) }))
      setMessage('Saved limit for ' + email)
    } catch (error) { setMessage(errorText(error)) }
    finally { setBusy(false) }
  }
  const rows = report?.accounts.filter(a => a.email.toLowerCase().includes(query.trim().toLowerCase()))
  return <div className="admin-card">
    <h3>Attachment limits</h3>
    <p>Across all workspaces per account. Leave blank for unlimited or enter 0 to pause uploads. Lowering a limit keeps existing files.</p>
    <input type="search" aria-label="Filter accounts" placeholder="Filter by email" value={query} onChange={e => setQuery(e.target.value)} />
    <p role="status">{busy ? 'Updating…' : message}</p>
    <div className="quota-list">
      {rows?.map(a => <form className="quota-row" key={a.id + '/' + a.limit} onSubmit={e => void save(e, a.id, a.email)}>
        <div><strong>{a.email}</strong><br/>{bytes(a.used)} used · {a.limit === null ? 'Unlimited' : a.limit + ' MiB limit'}</div>
        <label><input name="cap" type="number" min="0" max="1048576" step="1" placeholder="No limit" aria-label={'Limit in MiB for ' + a.email} defaultValue={a.limit ?? ''} /> MiB</label>
        <button type="submit" disabled={busy}>Save</button>
      </form>)}
      {rows?.length === 0 && <p>No matching accounts</p>}
    </div>
    {report && <p>File cleanup · {report.pending} queued or running · {report.failed} failed</p>}
  </div>
}
