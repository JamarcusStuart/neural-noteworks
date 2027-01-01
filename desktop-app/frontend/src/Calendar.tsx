import {useContext} from 'react'
import {PreferenceContext} from './theme'
import { scheduleDrag, slotMinute } from './calendarDrag'
import { useEffect, useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  CalendarDays,
  ArrowLeft,
} from 'lucide-react'
import './Calendar.css'
import './calendarDrag.css'

type CalendarEvent = {
  version: string
  id: string
  title: string
  date: string
  startTime: string
  endTime: string
  description: string
  color: string
}

type CalendarView = 'Day' | 'Week' | 'Month'

const STORAGE_KEY = 'neural-noteworking-calendar-events'
const COLORS = ['#4285f4', '#33b679', '#f6bf26', '#ea4335', '#a142f4']

function dateKey(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function monthLabel(date: Date) {
  return date.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  })
}

function startOfWeek(date: Date, monday:boolean) {
  const result = new Date(date)
  result.setDate(result.getDate() - ((result.getDay() + (monday ? 6 : 0)) % 7))
  result.setHours(0, 0, 0, 0)
  return result
}

function addDays(date: Date, amount: number) {
  const result = new Date(date)
  result.setDate(result.getDate() + amount)
  return result
}

export default function Calendar({onBack}:{onBack?:()=>void}) {
  const prefs=useContext(PreferenceContext)
  const monday=prefs.week==='Monday'
  const weekdays=monday?['Mon','Tue','Wed','Thu','Fri','Sat','Sun']:['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
  const [currentDate, setCurrentDate] = useState(() => new Date())
  const [selectedDate, setSelectedDate] = useState(() => dateKey(new Date()))
  const [view, setView] = useState<CalendarView>(prefs.view as CalendarView)
  const [events,setEvents]=useState<CalendarEvent[]>([])
  const [editing,setEditing]=useState<CalendarEvent|null>(null)
  const [keyId,setKeyId]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,report]=useState('')
  const [status,setStatus]=useState('Loading…')
  const [refresh,reload]=useState(0)
  const endpoint='/api/calendar'
  const [showCreate, setShowCreate] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newStart, setNewStart] = useState('09:00')
  const [newEnd, setNewEnd] = useState('10:00')
  const [newDescription, setNewDescription] = useState('')
  const [newColor, setNewColor] = useState(COLORS[0])
  const weekStart = useMemo(
    () => startOfWeek(currentDate,monday),
    [currentDate,monday]
  )

  const visibleDays = useMemo(() => {
    if (view === 'Day') return [new Date(currentDate)]

    if (view === 'Week') {
      return Array.from({ length: 7 }, (_, index) =>
        addDays(weekStart, index)
      )
    }

    const first = new Date(
      currentDate.getFullYear(),
      currentDate.getMonth(),
      1
    )
    const gridStart = startOfWeek(first,monday)

    return Array.from({ length: 42 }, (_, index) =>
      addDays(gridStart, index)
    )
  }, [currentDate, weekStart, view,monday])

  const miniCalendarDays = useMemo(() => {
    const first = new Date(
      currentDate.getFullYear(),
      currentDate.getMonth(),
      1
    )
    const gridStart = startOfWeek(first,monday)

    return Array.from({ length: 42 }, (_, index) =>
      addDays(gridStart, index)
    )
  }, [currentDate,monday])

  const from=dateKey(visibleDays[0] ?? currentDate)
  useEffect(()=>{
    const controller=new AbortController()
    setStatus('Loading…')
    setEvents([])
    void fetch(endpoint+'?from='+from,{signal:controller.signal,cache:'no-store'}).then(async res=>{
      if(!res.ok)throw Error()
      const data=await res.json()
      if(!Array.isArray(data.events))throw Error()
      if(!controller.signal.aborted){setEvents(data.events);setStatus('')}
    }).catch(()=>{if(!controller.signal.aborted)setStatus('Calendar unavailable. Try Refresh.')})
    return ()=>controller.abort()
  },[endpoint,from,refresh])
  useEffect(()=>{
    const focus=()=>{if(!showCreate&&!busy)reload(n=>n+1)}
    window.addEventListener('focus',focus)
    return ()=>window.removeEventListener('focus',focus)
  },[showCreate,busy])
  function edit(item:CalendarEvent){
    if(busy)return
    report('');setEditing(item);setSelectedDate(item.date);setNewTitle(item.title)
    setNewStart(item.startTime);setNewEnd(item.endTime);setNewDescription(item.description)
    setNewColor(item.color);setShowCreate(true)
  }
  async function write(payload:object, importing=false){
    if(busy)return
    setBusy(true);report('')
    try{
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
      const result=await response.json()
      if(!response.ok)throw Error(result.error||'Calendar update failed.')
      if(importing)report('Imported '+result.count+' new events. Browser copy retained.')
      else {setShowCreate(false);setCurrentDate(new Date(selectedDate+'T12:00:00'))}
      reload(n=>n+1)
    }catch(e){report(e instanceof Error?e.message:'Unable to save. Check your connection.')}
    finally{setBusy(false)}
  }
  function importOld(){
    if(!window.confirm('This browser previously shared one calendar across logins. Only continue on your own browser if all old events belong to you and should be copied into your personal calendar.'))return
    try{
      const old=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]')
      if(!Array.isArray(old)||!old.length){report('No browser events found.');return}
      if(old.length>250){report('More than 250 events. Browser data left unchanged.');return}
      if(!window.confirm('Copy '+old.length+' events to your personal calendar? The original browser copy will remain.'))return
      void write({action:'import',events:old.map(({id,title,date,startTime,endTime,description,color})=>({key:id,event:{title,date,startTime,endTime,description,color}}))},true)
    }catch{report('Cannot read old calendar. Browser data left unchanged.')}
  }

  function changePeriod(amount: number) {
    const next = new Date(currentDate)

    if (view === 'Day') {
      next.setDate(next.getDate() + amount)
    } else if (view === 'Week') {
      next.setDate(next.getDate() + amount * 7)
    } else {
      next.setMonth(next.getMonth() + amount)
    }

    setCurrentDate(next)
    setSelectedDate(dateKey(next))
  }

  function goToday() {
    const today = new Date()
    setCurrentDate(today)
    setSelectedDate(dateKey(today))
  }

  function openCreate(date = selectedDate, time = '09:00') {
    if(busy)return
    setEditing(null);setKeyId(crypto.randomUUID());report('')
    setSelectedDate(date)
    setNewTitle('')
    setNewDescription('')
    setNewStart(time)
    const end=Math.min(1439,Number(time.slice(0,2))*60+Number(time.slice(3))+parseInt(prefs.duration,10))
    setNewEnd(String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0'))
    setNewColor(COLORS[0])
    setShowCreate(true)
  }

  function createEvent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if(!newTitle.trim()||newEnd<=newStart){report('Enter a title and an end time after the start.');return}
    const fields={title:newTitle.trim(),date:selectedDate,startTime:newStart,endTime:newEnd,description:newDescription.trim(),color:newColor}
    void write(editing?{action:'edit',id:editing.id,version:editing.version,event:fields}:{action:'add',key:keyId,event:fields})
  }

  const heading = view === 'Month'
    ? monthLabel(currentDate)
    : view === 'Day'
      ? currentDate.toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        })
      : `${monthLabel(weekStart)}`
  return (
    <div className="calendar-page">
      <aside className="calendar-sidebar">
        {onBack&&<button className="calendar-today calendar-return" onClick={onBack}><ArrowLeft size={16}/> Workspaces</button>}
        <button
          className="calendar-create"
          onClick={() => openCreate()}
        >
          <Plus size={18} />
          Create event
        </button>

        <div className="calendar-mini">
          <div className="calendar-mini-heading">
            <strong>{monthLabel(currentDate)}</strong>
            <div>
              <button onClick={() => changePeriod(-1)}>
                <ChevronLeft size={16} />
              </button>
              <button onClick={() => changePeriod(1)}>
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <div className="calendar-mini-grid">
            {weekdays.map(d=>d[0]).map((day, index) => (
              <span key={index}>{day}</span>
            ))}

            {miniCalendarDays.map(day => {
              const key = dateKey(day)

              return (
                <button
                  key={key}
                  className={[
                    day.getMonth() !== currentDate.getMonth() ? 'muted' : '',
                    key === selectedDate ? 'active' : '',
                    key === dateKey(new Date()) ? 'today' : '',
                  ].join(' ')}
                  onClick={() => {
                    setCurrentDate(day)
                    setSelectedDate(key)
                    setView('Day')
                  }}
                >
                  {day.getDate()}
                </button>
              )
            })}
          </div>
        </div>

        <div className="calendar-sidebar-section">
          <h3>My calendar</h3>
          <p className="calendar-account-hint">All workspaces share this calendar.</p>
          <button className="calendar-today" disabled={busy} onClick={()=>reload(n=>n+1)}>Refresh</button>
          <button className="calendar-today" disabled={busy} onClick={importOld}>Import browser events</button>
        </div>

        <div className="calendar-sidebar-footer">
          <CalendarDays size={15} />
          <span>Neural Noteworking Calendar</span>
        </div>
      </aside>

      <main className="calendar-main">
        {!showCreate && (status||message) && <div role="status" style={{padding:10}}>{status||message} <button className="calendar-today" disabled={busy} onClick={()=>{report('');reload(n=>n+1)}}>Refresh</button></div>}
        <header className="calendar-toolbar">
          <div className="calendar-toolbar-left">
            <button className="calendar-today" onClick={goToday}>
              Today
            </button>

            <div className="calendar-navigation">
              <button aria-label="Previous" onClick={() => changePeriod(-1)}>
                <ChevronLeft size={20} />
              </button>
              <button aria-label="Next" onClick={() => changePeriod(1)}>
                <ChevronRight size={20} />
              </button>
            </div>

            <h1>{heading}</h1>
          </div>

          <div className="calendar-toolbar-right">
            <div className="calendar-view-switch">
              {(['Day', 'Week', 'Month'] as CalendarView[]).map(option => (
                <button
                  key={option}
                  className={view === option ? 'active' : ''}
                  onClick={() => setView(option)}
                >
                  {option}
                </button>
              ))}
            </div>

            <button
              className="calendar-toolbar-icon"
              aria-label="Create event"
              onClick={() => openCreate()}
            >
              <Plus size={19} />
            </button>
          </div>
        </header>

        {view === 'Month' ? (
          <section className="calendar-month-view">
            <div className="calendar-month-weekdays">
              {weekdays.map(day => (
                <div key={day}>{day}</div>
              ))}
            </div>

            <div className="calendar-month-grid">
              {visibleDays.map(day => {
                const key = dateKey(day)
                const dayEvents = events
                  .filter(item => item.date === key)
                  .sort((a, b) => a.startTime.localeCompare(b.startTime))

                return (
                  <div
                    key={key}
                    className={`calendar-month-day ${day.getMonth() !== currentDate.getMonth() ? 'muted' : ''}`}
                    onClick={() => {
                      setCurrentDate(day)
                      setSelectedDate(key)
                      setView('Day')
                    }}
                  >
                    <span className={key === dateKey(new Date()) ? 'today-number' : ''}>
                      {day.getDate()}
                    </span>

                    {dayEvents.map(item => (
                      <div
                        key={item.id}
                        className="calendar-month-event" onClick={e=>{e.stopPropagation();edit(item)}}
                        style={{ backgroundColor: item.color }}
                        title={`${item.startTime} ${item.title}`}
                      >
                        {item.title}
                      </div>
                    ))}

                    <button
                      className="calendar-month-add"
                      onClick={event => {
                        event.stopPropagation()
                        openCreate(key)
                      }}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        ) : (
          <section className="calendar-schedule">
            <div className="calendar-schedule-header">
              <div className="calendar-time-gutter" />

              {visibleDays.map(day => {
                const key = dateKey(day)

                return (
                  <button
                    key={key}
                    className={`calendar-date-heading ${key === dateKey(new Date()) ? 'today' : ''}`}
                    onClick={() => {
                      setCurrentDate(day)
                      setSelectedDate(key)
                      setView('Day')
                    }}
                  >
                    <span>{day.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                    <strong>{day.getDate()}</strong>
                  </button>
                )
              })}
            </div>

            <div className="calendar-schedule-scroll">
              <div className="calendar-schedule-grid">
                <div className="calendar-time-column">
                  {Array.from({ length: 24 }, (_, hour) => (
                    <div className="calendar-hour-label" key={hour}>
                      {prefs.clock==='24 hour' ? String(hour).padStart(2,'0')+':00' : hour === 0
                        ? ''
                        : new Date(2000, 0, 1, hour).toLocaleTimeString('en-US', {
                            hour: 'numeric',
                            hour12: true,
                          })}
                    </div>
                  ))}
                </div>

                {visibleDays.map(day => {
                  const key = dateKey(day)
                  const dayEvents = events.filter(item => item.date === key)

                  return (
                    <div className="calendar-day-column" key={key}>
                      {Array.from({ length: 24 }, (_, hour) => (
                        <button
                          key={hour}
                          className="calendar-hour-slot"
                          aria-label={`Create event on ${key} at ${hour}:00`}
                          data-plan-slot=""
                          data-plan-minute={slotMinute(key,
                                                      `${String(hour).padStart(2, '0')}:00`)}
                          onPointerDown={pointer => scheduleDrag(pointer.nativeEvent, pointer.currentTarget, (start, end) => {
                            openCreate(
                                                      key,
                                                      `${String(hour).padStart(2, '0')}:00`
                                                    )
                            setNewStart(start)
                            setNewEnd(end)
                          })}
                          onClick={() => openCreate(
                            key,
                            `${String(hour).padStart(2, '0')}:00`
                          )}
                        />
                      ))}

                      {dayEvents.map(item => {
                        const [startHour, startMinute] = item.startTime.split(':').map(Number)
                        const [endHour, endMinute] = item.endTime.split(':').map(Number)
                        const top = (startHour * 60 + startMinute) / 60 * 64
                        const height = Math.max(
                          ((endHour * 60 + endMinute) - (startHour * 60 + startMinute)) / 60 * 64,
                          24
                        )

                        return (
                          <button
                            key={item.id}
                            className="calendar-timed-event" onClick={()=>edit(item)}
                            style={{
                              top: `${top}px`,
                              height: `${height}px`,
                              backgroundColor: item.color,
                            }}
                            title={`${item.startTime}–${item.endTime} ${item.title}`}
                          >
                            <strong>{item.title}</strong>
                            <span>{item.startTime} – {item.endTime}</span>
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        )}
      </main>
      {showCreate && (
        <div
          className="calendar-modal-backdrop"
          onClick={() => {if(!busy){setShowCreate(false);report('')}}}
        >
          <form
            className="calendar-event-modal"
            onSubmit={createEvent}
            onClick={event => event.stopPropagation()}
          >
            <div className="calendar-modal-heading">
              <h2>{editing?'Edit event':'Create event'}</h2>
              <button
                type="button"
                onClick={() => {if(!busy){setShowCreate(false);report('')}}}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <input
              className="calendar-title-input"
              autoFocus
              required
              maxLength={300} placeholder="Add title"
              value={newTitle}
              onChange={event => setNewTitle(event.target.value)}
            />

            <label>Date</label>
            <input
              type="date"
              value={selectedDate}
              onChange={event => setSelectedDate(event.target.value)}
              required
            />

            <label>Time</label>
            <div className="calendar-time-fields">
              <input
                type="time"
                value={newStart}
                onChange={event => setNewStart(event.target.value)}
                required
              />
              <span>to</span>
              <input
                type="time"
                value={newEnd}
                onChange={event => setNewEnd(event.target.value)}
                required
              />
            </div>

            <label>Description</label>
            <textarea
              value={newDescription}
              onChange={event => setNewDescription(event.target.value)}
              placeholder="Add a description"
              maxLength={10000} rows={3}
            />

            <label>Event color</label>
            <div className="calendar-colors">
              {COLORS.map(color => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Choose ${color}`}
                  className={newColor === color ? 'active' : ''}
                  style={{ backgroundColor: color }}
                  onClick={() => setNewColor(color)}
                />
              ))}
            </div>

            {message&&<p role="alert">{message}</p>}
            {editing&&<button type="button" className="calendar-today" disabled={busy} onClick={()=>{if(window.confirm('Delete this event?'))void write({action:'delete',id:editing.id,version:editing.version})}}>Delete event</button>}
            <div className="calendar-modal-actions">
              <button
                type="button"
                onClick={() => {if(!busy){setShowCreate(false);report('')}}}
              >
                Cancel
              </button>
              <button type="submit" disabled={busy}>{busy?'Saving…':'Save'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
