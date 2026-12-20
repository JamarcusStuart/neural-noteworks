import { Node as TiptapNode } from '@tiptap/core'
import { NodeSelection, Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { boundLayout, gesture, paintBands, type Box, type Corner, type MediaLayout } from './mediaLayout'

type Attrs = MediaLayout & { kind: 'image' | 'video'; alt: string; attachmentId: string }

// Bind the URL to the editor's current note. An attachment ID alone grants no access.
export function mediaNode(base: string) {
  let pending = 0
  let settling = 0
  let root:HTMLElement | null = null
  const items = new Map<HTMLElement, {frame: HTMLElement; layout: MediaLayout}>()
  function schedule() {
    if (!pending) pending=requestAnimationFrame(layoutPage)
  }
  function layoutPage() {
    if (pending) cancelAnimationFrame(pending)
    pending=0
    if (!root?.isConnected) return
    const host=root.querySelector<HTMLElement>(':scope > .nn-reservations')
    if (!host) return
    const css=getComputedStyle(root)
    const inset=parseFloat(css.paddingLeft)
    const pad=parseFloat(css.paddingTop)
    const width=root.clientWidth-inset-parseFloat(css.paddingRight)
    if (width<=0) return
    const top=root.getBoundingClientRect().top+pad
    const nodes=Array.from(root.querySelectorAll<HTMLElement>('figure.nn-media'))
    const boxes:Box[]=[]
    const auto:Box[]=[]
    const entries=nodes.flatMap(dom=>{
      const item=items.get(dom)
      if (!item) return []
      const {layout:a,frame}=item
      const x=width*a.x/100,w=width*a.width/100
      frame.style.width=w+'px'
      frame.style.left=(inset+x)+'px'
      return [{dom,frame,a,x,w}]
    })
    for (const {dom,frame,a,x,w} of entries) {
      const box={x,w,y:a.floatY ?? Math.max(0,dom.getBoundingClientRect().top-top),h:frame.offsetHeight}
      if (a.floatY==null) auto.push(box)
      else boxes.push(box)
    }
    // Undragged uploads follow their paragraphs. Prevent consecutive uploads
    // from landing on each other. An explicit drop always retains its position.
    for (const b of auto) {
      for (const other of [...boxes].sort((a,b)=>a.y-b.y)) {
        if (b.x<other.x+other.w && b.x+b.w>other.x && b.y<other.y+other.h+20 &&
          b.y+b.h+20>other.y) b.y=other.y+other.h+24
      }
      boxes.push(b)
    }
    let index=0
    for(const {frame,a} of entries) {
      const y=a.floatY ?? auto[index++].y
      frame.style.top=(pad+y)+'px'
    }
    const prev=host.dataset.plan
    paintBands(host,width,boxes)
    if (auto.length && prev!==host.dataset.plan && settling<4) {
      settling++
      schedule()
    } else settling=0
  }

  return TiptapNode.create({
    name: 'noteMedia',
    group: 'block',
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes() {
      return {
        attachmentId: { default: null }, kind: { default: 'image' },
        width: { default: 64 }, x: { default: 18 }, gap: { default: 0 }, floatY: { default: null },
        alt: { default: '' },
      }
    },
    // Copy as a description. Pasting a private ID into a different note would
    // otherwise make that note impossible to save.
    renderHTML({ node }) {
      return ['p', String(node.attrs.alt || node.attrs.kind)]
    },
    addProseMirrorPlugins() {
      if (!this.editor.options.editable) return []
      // A single non-document widget protects lines even ABOVE the original
      // node. It is excluded from serialization, undo, search and clipboard.
      const spacer=Decoration.widget(0,()=>{
        const el=document.createElement('div')
        el.className='nn-reservations'
        el.setAttribute('aria-hidden','true')
        return el
      },{key:'nn-reservations',side:-1,ignoreSelection:true})
      return [new Plugin({
        props:{
          decorations(state) {
            return DecorationSet.create(state.doc,[spacer])
          },
        },
        view(v) {
          root=v.dom
          const observer=new ResizeObserver(schedule)
          observer.observe(root)
          schedule()
          return {
            update(next,prev) {
              if (next.state.doc!==prev.doc) schedule()
            },
            destroy() {
              observer.disconnect()
              cancelAnimationFrame(pending)
              pending=0
              root=null
            },
          }
        },
      })]
    },
    addNodeView() {
      return ({ node, getPos, editor, view }) => {
        let current = node
        const initial = node.attrs as Attrs
        const dom = document.createElement('figure')
        dom.className = 'nn-media'
        dom.contentEditable = 'false'
        const frame = document.createElement('div')
        frame.className = 'nn-media-frame'
        dom.append(frame)
        const media = initial.kind === 'video' ? document.createElement('video') : document.createElement('img')
        media.draggable = false
        if (media instanceof HTMLVideoElement) {
          media.controls = true
          media.playsInline = true
          media.preload = editor.options.editable ? 'metadata' : 'none'
        } else {
          media.decoding = 'async'
          media.loading = 'lazy'
        }
        const problem = document.createElement('span')
        problem.hidden = true
        problem.textContent = 'Media unavailable'
        media.onerror = () => {
          media.hidden = true
          problem.hidden = false
        }
        media.src = base + '/' + encodeURIComponent(initial.attachmentId) + '/media'
        frame.append(media, problem)

        function anchored() { return boundLayout(current.attrs as Attrs) }
        const item={frame,layout:anchored()}
        const resize=new ResizeObserver(schedule)
        if (editor.options.editable) {
          items.set(dom,item)
          resize.observe(frame)
        }
        function draw(a:MediaLayout) {
          item.layout=a
          if (!editor.options.editable) {
            dom.style.width=a.width+'%'
            dom.style.marginLeft=a.x+'%'
          } else schedule()
        }
        function refresh() {
          draw(anchored())
          const a = current.attrs as Attrs
          if (media instanceof HTMLImageElement) media.alt = a.alt
          else media.setAttribute('aria-label', a.alt || 'Video')
        }
        refresh()

        function select() {
          if (editor.isDestroyed || !editor.isEditable) return
          const pos = getPos()
          if (pos !== undefined && !(view.state.selection instanceof NodeSelection &&
            view.state.selection.from === pos)) {
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc,pos)))
          }
        }
        media.addEventListener('pointerdown', select)
        function commit(layout: MediaLayout) {
          const pos = getPos()
          if (pos === undefined || editor.isDestroyed || !editor.isEditable) return
          const tr = view.state.tr
          if (tr.doc.nodeAt(pos) !== current) return
          const attrs = { ...current.attrs, ...boundLayout(layout) }
          tr.setNodeMarkup(pos,undefined,attrs)
          view.dispatch(tr.setSelection(NodeSelection.create(tr.doc,pos)))
        }

        function coordinates() {
          const a=anchored()
          return {...a,floatY:a.floatY ?? Math.max(0,frame.offsetTop-parseFloat(getComputedStyle(view.dom).paddingTop))}
        }
        let cancel = () => {}
        function start(e: PointerEvent, mode: Corner | 'move', grip: HTMLElement) {
          if (!e.isPrimary || e.button !== 0 || !editor.isEditable) return
          e.preventDefault()
          e.stopPropagation()
          cancel()
          select()
          if (getPos() === undefined) return
          const startDoc = view.state.doc
          layoutPage()
          const a = coordinates()
          const scroll = dom.closest<HTMLElement>(window.matchMedia('(max-width:700px)').matches
            ? '.note-page' : '.note-editor-main')
          const scrollTop = scroll?.scrollTop ?? 0
          const rect = frame.getBoundingClientRect()
          const column = rect.width * 100 / a.width
          const controller = new AbortController()
          const opts = {signal:controller.signal}
          let raf = 0, dx = 0, dy = 0, pointerY = e.clientY
          let layout: MediaLayout = a
          let moved = false
          function preview() {
            raf = 0
            if (!moved) return
            if (mode === 'move' && scroll) {
              const bounds = scroll.getBoundingClientRect()
              const edge = pointerY < bounds.top + 42 ? -8 : pointerY > bounds.bottom - 42 ? 8 : 0
              if (edge) {
                const old = scroll.scrollTop
                scroll.scrollTop += edge
                if (old !== scroll.scrollTop) raf = requestAnimationFrame(preview)
              }
            }
            const scrolled = (scroll?.scrollTop ?? 0) - scrollTop
            const shift = dy + scrolled
            layout = gesture(a,mode,dx,shift,column,rect.height)
            item.layout=layout
            layoutPage()
          }
          function finish(save: boolean) {
            if (controller.signal.aborted) return
            if (raf) cancelAnimationFrame(raf)
            if (save && moved) preview()
            if (raf) cancelAnimationFrame(raf)
            controller.abort()
            cancel = () => {}
            if (grip.hasPointerCapture(e.pointerId)) grip.releasePointerCapture(e.pointerId)
            dom.classList.remove('nn-dragging')
            refresh()
            if (save && moved && !editor.isDestroyed && startDoc === view.state.doc) commit(layout)
          }
          cancel = () => finish(false)
          grip.setPointerCapture(e.pointerId)
          grip.addEventListener('pointermove', event => {
            if (event.pointerId !== e.pointerId) return
            dx = event.clientX - e.clientX
            dy = event.clientY - e.clientY
            pointerY = event.clientY
            if (!moved && Math.hypot(dx,dy) < 3) return
            moved = true
            dom.classList.add('nn-dragging')
            if (!raf) raf = requestAnimationFrame(preview)
          },opts)
          grip.addEventListener('pointerup', event => {
            if (event.pointerId !== e.pointerId) return
            dx = event.clientX-e.clientX
            dy = event.clientY-e.clientY
            pointerY = event.clientY
            if (Math.hypot(dx,dy)>=3) moved=true
            finish(true)
          },opts)
          grip.addEventListener('lostpointercapture',cancel,opts)
          grip.addEventListener('pointercancel',cancel,opts)
          window.addEventListener('blur',cancel,opts)
          window.addEventListener('keydown',event => {
            if (event.key === 'Escape') { event.preventDefault(); cancel() }
          },opts)
        }

        function handle(mode: Corner | 'move',label:string) {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'nn-grip nn-' + mode
          button.title = label
          button.setAttribute('aria-label',label)
          button.onpointerdown = e => start(e, mode, button)
          button.onclick = select
          button.onkeydown = e => {
            if (!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key)) return
            e.preventDefault()
            const a=coordinates()
            const r=frame.getBoundingClientRect()
            const step=e.shiftKey ? 30 : 8
            const dx=e.key==='ArrowLeft' ? -step : e.key==='ArrowRight' ? step : 0
            const dy=e.key==='ArrowUp' ? -step : e.key==='ArrowDown' ? step : 0
            commit(gesture(a,mode,dx,dy,r.width*100/a.width,r.height))
          }
          frame.append(button)
        }
        if (editor.options.editable) {
          handle('move','Drag to move, or use the arrow keys')
          handle('nw','Resize from top left')
          handle('ne','Resize from top right')
          handle('sw','Resize from bottom left')
          handle('se','Resize from bottom right')
          if (media instanceof HTMLImageElement) {
            media.addEventListener('pointerdown',e => {
              start(e,'move',media)
            })
          }
        }
        return {
          dom,
          stopEvent: event => event.target instanceof Element && !!event.target.closest('button,video,img'),
          ignoreMutation: () => true,
          update(next) {
            if (next.type !== current.type || next.attrs.attachmentId !== initial.attachmentId ||
              next.attrs.kind !== initial.kind) return false
            current = next
            refresh()
            return true
          },
          destroy() {
            cancel()
            resize.disconnect()
            items.delete(dom)
            schedule()
            media.onerror = null
            if (media instanceof HTMLVideoElement) {
              media.pause()
              media.removeAttribute('src')
              media.load()
            }
          },
        }
      }
    },
  })
}
