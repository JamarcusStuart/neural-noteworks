const step = 15
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo,n))
export function clock(minutes: number) {
  return String(Math.floor(minutes / 60)).padStart(2,'0') + ':' + String(minutes % 60).padStart(2,'0')
}
export function selection(anchor: number, cursor: number) {
  const a = clamp(Math.round(anchor / step) * step, 0, 1425)
  const b = clamp(Math.round(cursor / step) * step, 0, 1440)
  return { start: Math.min(a,b), end: Math.min(1439, b === a ? a + step : Math.max(a,b)) }
}
export function slotMinute(...args: unknown[]) {
  for (const v of args) {
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 24) return v * 60
    if (typeof v === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(v)) {
      const [h,m] = v.split(':')
      return Number(h)*60 + Number(m)
    }
  }
  return undefined
}

export function scheduleDrag(e: PointerEvent, slot: HTMLElement, accept: (start:string,end:string)=>void) {
  if (!e.isPrimary || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
  const bounds = slot.getBoundingClientRect()
  if (!bounds.height || !bounds.width) return
  const center = bounds.left + bounds.width / 2
  const grid = slot.closest('main') ?? slot.ownerDocument
  const column = Array.from(grid.querySelectorAll<HTMLElement>('[data-plan-slot]')).filter(el => {
    const r = el.getBoundingClientRect()
    return r.height && center >= r.left && center < r.right
  }).sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top)
  const index = column.indexOf(slot)
  if (index < 0) return
  const minute = slot.dataset.planMinute === undefined
    ? (column.length === 24 ? index*60 : NaN) : Number(slot.dataset.planMinute)
  if (!Number.isFinite(minute)) return
  const neighbor = column[index+1] ?? column[index-1]
  const spacing = neighbor ? Math.abs(neighbor.getBoundingClientRect().top - bounds.top) : bounds.height
  const delta = neighbor ? Math.abs(Number(neighbor.dataset.planMinute)-minute) : 0
  const duration = delta > 0 && delta <= 60 ? delta : 60
  const pixels = (spacing > 0 && spacing < bounds.height*1.5 ? spacing : bounds.height) / duration
  const anchor = minute + (e.clientY-bounds.top)/pixels
  let scroll: HTMLElement | null = slot.parentElement
  while (scroll && !(scroll.scrollHeight > scroll.clientHeight && /auto|scroll/.test(getComputedStyle(scroll).overflowY))) scroll = scroll.parentElement
  const touch = e.pointerType === 'touch'
  let y = e.clientY, active = false, frame = 0, done = false
  const abort = new AbortController()
  const options = {capture:true,signal:abort.signal}
  const preview = document.createElement('div')
  preview.className = 'nn-plan-preview'
  const label = document.createElement('div')
  label.className = 'nn-plan-label'
  preview.append(label)
  const host = slot.closest<HTMLElement>('.app-shell') ?? document.body
  const range = () => selection(anchor, minute + (y-slot.getBoundingClientRect().top)/pixels)
  function paint() {
    frame = 0
    if (done || !active) return
    if (!slot.isConnected) return cancel()
    const box = scroll?.getBoundingClientRect()
    const top = Math.max(0,box?.top ?? 0)
    const bottom = Math.min(innerHeight,box?.bottom ?? innerHeight)
    if (scroll) {
      const speed = y < top+32 ? -Math.ceil((top+32-y)/4) : y > bottom-32 ? Math.ceil((y-bottom+32)/4) : 0
      const before = scroll.scrollTop
      scroll.scrollTop += clamp(speed,-12,12)
      if (before !== scroll.scrollTop) frame = requestAnimationFrame(paint)
    }
    const r = slot.getBoundingClientRect()
    const {start,end} = range()
    const t = Math.max(top,r.top+(start-minute)*pixels)
    const b = Math.min(bottom,r.top+(end-minute)*pixels)
    Object.assign(preview.style,{left:(r.left+3)+'px',width:Math.max(1,r.width-6)+'px',top:t+'px',height:Math.max(1,b-t)+'px'})
    label.textContent = clock(start)+' – '+clock(end)
    label.style.top = (b-t < 25 ? (t > top+30 ? -27 : b-t+3) : 3)+'px'
    label.style.left = Math.min(4,innerWidth-r.left-119)+'px'
  }
  function queue() { if (active && !frame) frame = requestAnimationFrame(paint) }
  function begin() {
    if (done || active) return
    active = true
    host.append(preview)
    document.body.classList.add('nn-plan-dragging')
    try { slot.setPointerCapture(e.pointerId) } catch { /* window listeners remain active */ }
    queue()
  }
  const hold = touch ? window.setTimeout(begin,340) : 0
  function cleanup() {
    done = true
    abort.abort()
    clearTimeout(hold)
    cancelAnimationFrame(frame)
    preview.remove()
    document.body.classList.remove('nn-plan-dragging')
    if (slot.hasPointerCapture(e.pointerId)) slot.releasePointerCapture(e.pointerId)
  }
  function blockClick() {
    const stop = (ev: MouseEvent) => {
      if (ev.detail === 0) return
      ev.preventDefault()
      ev.stopImmediatePropagation()
      remove()
    }
    function remove() {
      window.removeEventListener('click',stop,true)
      window.removeEventListener('pointerdown',remove,true)
    }
    window.addEventListener('click',stop,true)
    window.addEventListener('pointerdown',remove,true)
    window.setTimeout(remove,550)
  }
  function cancel() { if (active) blockClick(); cleanup() }
  window.addEventListener('pointermove',ev=>{
    if (ev.pointerId !== e.pointerId) return
    y = ev.clientY
    if (!active && touch && Math.hypot(ev.clientX-e.clientX,y-e.clientY)>8) return cleanup()
    if (!touch && Math.abs(y-e.clientY)>=4) begin()
    if (active) { ev.preventDefault(); queue() }
  },options)
  window.addEventListener('pointerup',ev=>{
    if (ev.pointerId !== e.pointerId) return
    y = ev.clientY
    if (!active || !slot.isConnected) return cleanup()
    const {start,end} = range()
    blockClick()
    cleanup()
    accept(clock(start),clock(end))
  },options)
  window.addEventListener('touchmove',ev=>{ if (active && ev.cancelable) ev.preventDefault() },{...options,passive:false})
  window.addEventListener('contextmenu',ev=>{ if (active || touch) ev.preventDefault() },options)
  window.addEventListener('pointercancel',ev=>{ if (ev.pointerId === e.pointerId) cancel() },options)
  window.addEventListener('pointerdown',ev=>{ if (ev.pointerId !== e.pointerId) cancel() },options)
  window.addEventListener('keydown',ev=>{ if (ev.key === 'Escape') { ev.preventDefault(); cancel() } },options)
  window.addEventListener('blur',cancel,options)
  window.addEventListener('resize',cancel,options)
  window.addEventListener('scroll',queue,options)
}
