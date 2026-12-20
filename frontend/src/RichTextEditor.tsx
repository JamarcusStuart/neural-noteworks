import { useEditor, EditorContent, useEditorState, type Editor } from '@tiptap/react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Bold, Italic, Underline, Strikethrough, Link, Upload, Trash2, Undo2, Redo2,
  List, ListOrdered, Quote, Code, Minus, Highlighter, Type, RemoveFormatting,
  TextAlignStart, TextAlignCenter, TextAlignEnd, TextAlignJustify, X,
} from 'lucide-react'
import {
  emptyNoteContent, noteExtensions, normalizeNoteContent,
  FONT_FAMILIES, FONT_SIZES, type NoteContent,
} from './noteContent'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { mediaNode } from './mediaNode'
import { type MediaLayout } from './mediaLayout'
import { acceptMedia, useMediaUpload } from './useMediaUpload'
import './RichTextEditor.css'
import {Desk} from './Desk'
import './Desk.css'

type Props = {
  spell?:string
  mediaBase: string
  content: NoteContent
  onChange: (content: NoteContent) => void
  readOnly?: boolean
}

export function RichTextViewer({ content, mediaBase }: Pick<Props,'content'|'mediaBase'>) {
  const editor = useEditor({
    extensions: [...noteExtensions, mediaNode(mediaBase)],
    content: content ?? emptyNoteContent(),
    editable: false,
    immediatelyRender: false,
  })

  useEffect(() => {
    if (!editor) return

    const nextContent = normalizeNoteContent(content)
    if (JSON.stringify(editor.getJSON()) !== JSON.stringify(nextContent)) {
      editor.commands.setContent(nextContent, { emitUpdate: false })
    }
  }, [editor, content])

  return editor
    ? <EditorContent editor={editor} className="inspector-rich-content" />
    : null
}

const levels = [1, 2, 3, 4, 5, 6] as const
const alignment = [
  ['left', TextAlignStart], ['center', TextAlignCenter],
  ['right', TextAlignEnd], ['justify', TextAlignJustify],
] as const
const swatches = [
  '#171e29', '#68758a', '#ffffff', '#ed5264', '#ef8847', '#fff176',
  '#50c899', '#39bad6', '#407ce4', '#a08bff', '#dd78ce', '#ffc5ce',
]

type Panel = 'Text color' | 'Highlight' | 'Link'

function Toolbar({ editor, media }: { editor: Editor; media: ReturnType<typeof useMediaUpload> }) {
  const files = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      style: e.getAttributes('textStyle'),
      layout: e.isActive('noteMedia') && e.state.selection.to - e.state.selection.from === 1 ? e.getAttributes('noteMedia') as MediaLayout : null,
      highlight: e.getAttributes('highlight').color,
      block: e.state.selection.$from.parent.type.name,
      attrs: e.state.selection.$from.parent.attrs,
      undo: e.can().undo(),
      redo: e.can().redo(),
      active: Object.fromEntries([
        'bold', 'italic', 'underline', 'strike', 'link', 'bulletList',
        'orderedList', 'blockquote', 'codeBlock', 'code',
      ].map(key => [key, e.isActive(key)])),
    }),
  })
  const { style, active, attrs, block, layout } = state
  const resetMedia = () => editor.chain().focus().updateAttributes('noteMedia',
    {width:44,x:0,gap:0,floatY:null}).run()
  function typeBeside() {
    const {state,view} = editor
    const sel = state.selection
    if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'noteMedia') return
    // Once moved, the original document anchor can be far away. Prefer
    // the visible line beside the frame when that line already exists.
    const el = view.nodeDOM(sel.from)
    const frame = el instanceof HTMLElement ? el.querySelector('.nn-media-frame') : null
    if (frame && sel.node.attrs.floatY != null) {
      const r = frame.getBoundingClientRect()
      const area = view.dom.getBoundingClientRect()
      const left = r.left-area.left > area.right-r.right ? r.left-24 : r.right+24
      if (left > area.left && left < area.right) {
        const hit = view.posAtCoords({left,top:r.top+14})
        if (hit && state.doc.resolve(hit.pos).parent.type.name==='paragraph') {
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc,hit.pos)).scrollIntoView())
          view.focus()
          return
        }
      }
    }
    const pos = sel.to
    const tr = state.tr
    // Never replace existing text. A new paragraph is needed only at the
    // end, or before a second attachment, heading, list, etc.
    if (tr.doc.nodeAt(pos)?.type.name !== 'paragraph') {
      const paragraph = state.schema.nodes.paragraph
      if (!paragraph) return
      tr.insert(pos,paragraph.create())
    }
    tr.setSelection(TextSelection.create(tr.doc,pos+1))
    view.dispatch(tr.scrollIntoView())
    view.focus()
  }
  const plain = active.codeBlock || active.code || !!layout
  const focus = () => editor.chain().focus()
  const close = () => {
    setPanel(null)
    editor.commands.focus()
  }
  const show = (next: Panel) => {
    setError('')
    setUrl(next === 'Link' ? editor.getAttributes('link').href ?? '' : '')
    setPanel(panel === next ? null : next)
  }
  const tool = (label: string, icon: ReactNode, action: () => void,
    pressed?: boolean, disabled = false) => (
    <button key={label} type="button" title={label} aria-label={label}
      aria-pressed={pressed} disabled={disabled}
      onMouseDown={e => e.preventDefault()} onClick={action}>{icon}</button>
  )
  const setStyle = (key: string, value: string | null) => {
    focus().setMark('textStyle', { [key]: value || null }).removeEmptyTextStyle().run()
  }
  const stepSize=(delta:number)=>{
    const sizes=[...FONT_SIZES]
    const at=sizes.indexOf(style.fontSize||'15px')
    setStyle('fontSize',sizes[Math.min(sizes.length-1,Math.max(0,at+delta))]||'15px')
  }
  const paint = (color: string | null) => {
    if (panel === 'Highlight') {
      if (color) focus().setMark('highlight', { color }).run()
      else focus().unsetMark('highlight').run()
    } else setStyle('color', color)
    setPanel(null)
  }
  const insert = () => {
    const value = url.trim()
    if (!value && active.link) {
      focus().extendMarkRange('link').unsetLink().run()
      close()
      return
    }
    try {
      if (!value) throw new Error()
      const parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : 'https://' + value)
      if (parsed.href.length > 2048 || !(parsed.protocol === 'https:' ||
        parsed.protocol === 'http:' || parsed.protocol === 'mailto:')) throw new Error()
      const href = parsed.href
      if (editor.state.selection.empty && !active.link) {
        focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
      } else focus().extendMarkRange('link').setLink({ href }).run()
      close()
    } catch {
      setError('Enter a web address or mailto link.')
    }
  }

  return <div className="nn-tools" role="group" aria-label="Document formatting"
    onKeyDown={e => { if (panel && e.key === 'Escape') { e.stopPropagation(); close() } }}>
    <Desk editor={editor} upload={()=>files.current?.click()} />
    <input ref={files} type="file" hidden multiple accept={acceptMedia} aria-label="Choose photos or videos"
      onChange={e => {
        if (e.target.files?.length) void media.upload(e.target.files)
        e.target.value = ''
      }} />
    <div className="nn-toolbar-line">
      <div className="nn-controls">
        <div className="nn-row" inert={!!layout}>
          <div>
            {tool('Undo', <Undo2 />, () => focus().undo().run(), undefined, !state.undo)}
            {tool('Redo', <Redo2 />, () => focus().redo().run(), undefined, !state.redo)}
          </div>
          <div>
            <select aria-label="Paragraph style" value={block === 'heading' ? attrs.level : block === 'codeBlock' ? 'code' : ''}
              onChange={e => {
                const value = e.target.value
                const level = levels.find(n => String(n) === value)
                if (level) focus().setHeading({ level }).run()
                else if (value === 'code') focus().setCodeBlock().run()
                else focus().setParagraph().run()
              }}>
              <option value="">Normal text</option>
              {levels.map(n => <option key={n} value={n}>Heading {n}</option>)}
              <option value="code">Code block</option>
            </select>
            <select aria-label="Font family" disabled={plain} value={style.fontFamily ?? ''}
              onChange={e => setStyle('fontFamily', e.target.value)}>
              <option value="">Default font</option>
              {[...FONT_FAMILIES].map(f => <option key={f} style={{ fontFamily: f }}>{f}</option>)}
            </select>
            {tool('Decrease font size','−',()=>stepSize(-1),undefined,plain)}
            <select aria-label="Font size in pixels" disabled={plain} value={style.fontSize ?? ''}
              onChange={e => setStyle('fontSize', e.target.value)}>
              <option value="">Auto</option>
              {[...FONT_SIZES].map(s => <option key={s} value={s}>{s.slice(0, -2)}</option>)}
            </select>
            {tool('Increase font size','+',()=>stepSize(1),undefined,plain)}
          </div>
          <div>
            {tool('Bold', <Bold />, () => focus().toggleBold().run(), active.bold, plain)}
            {tool('Italic', <Italic />, () => focus().toggleItalic().run(), active.italic, plain)}
            {tool('Underline', <Underline />, () => focus().toggleUnderline().run(), active.underline, plain)}
            {tool('Strikethrough', <Strikethrough />, () => focus().toggleStrike().run(), active.strike, plain)}
            {tool('Text color', <><Type /><i style={{ background: style.color ?? 'currentColor' }} /></>, () => show('Text color'), panel === 'Text color', plain)}
            {tool('Highlight', <><Highlighter /><i style={{ background: state.highlight ?? '#fff176' }} /></>, () => show('Highlight'), panel === 'Highlight', plain)}
            {tool('Clear inline formatting', <RemoveFormatting />, () => focus().unsetAllMarks().run())}
          </div>
          <div>
            {alignment.map(([value, Icon]) => tool('Align ' + value, <Icon />, () =>
              focus().updateAttributes('heading', { textAlign: value })
                .updateAttributes('paragraph', { textAlign: value }).run(),
            (attrs.textAlign ?? 'left') === value, active.codeBlock))}
          </div>
          <div>
            {tool('Bulleted list', <List />, () => focus().toggleBulletList().run(), active.bulletList)}
            {tool('Numbered list', <ListOrdered />, () => focus().toggleOrderedList().run(), active.orderedList)}
            {tool('Quote', <Quote />, () => focus().toggleBlockquote().run(), active.blockquote)}
            {tool('Code block', <Code />, () => focus().toggleCodeBlock().run(), active.codeBlock)}
          </div>
          <div>
            {tool('Link', <Link />, () => show('Link'), active.link || panel === 'Link', plain)}
            {tool('Divider', <Minus />, () => focus().setHorizontalRule().run())}
          </div>
        </div>
        {layout && <div className="nn-layout" role="group" aria-label="Media placement">
          <span className="nn-media-hint">Drag to position · Corners resize</span>
          <button type="button" onMouseDown={e => e.preventDefault()} onClick={typeBeside}>Type beside</button>
          <button type="button" onClick={resetMedia}>Reset</button>
          {tool('Remove from note',<Trash2 />,() => focus().deleteSelection().run())}
        </div>}
      </div>
      <button className="nn-add-media" type="button" aria-label="Upload photos or videos" title="Upload photos or videos · 25 MiB each"
        disabled={!!media.message} onMouseDown={e => e.preventDefault()}
        onClick={() => { setPanel(null); files.current?.click() }}>
        <Upload /><span>Upload</span>
      </button>
    </div>
    {media.message && <div className="nn-panel nn-progress" role="status">
      <span>{media.message}</span><button type="button" onClick={media.cancel}>Cancel</button>
    </div>}
    {media.error && <div className="nn-panel" role="alert">
      <span>{media.error}</span>{tool('Dismiss',<X />,media.dismiss)}
    </div>}
    {!layout && panel && <div className="nn-panel">
      <strong>{panel}</strong>
      {panel === 'Text color' || panel === 'Highlight' ? <>
        {swatches.map(color => <button key={color} type="button" className="nn-dot"
          aria-label={panel + ' ' + color} title={color} style={{ backgroundColor: color }}
          onMouseDown={e => e.preventDefault()} onClick={() => paint(color)} />)}
        <input type="color" title="Custom color" aria-label="Custom color"
          defaultValue={panel === 'Highlight' ? state.highlight ?? '#fff176' : style.color ?? '#407ce4'}
          key={panel} ref={picker} />
        <button type="button" onClick={() => picker.current && paint(picker.current.value)}>Apply custom</button>
        <button type="button" onClick={() => paint(null)}>Reset</button>
      </> : <>
        <input autoFocus type="text" aria-label={panel + ' address'} placeholder="https://"
          value={url} onChange={e => setUrl(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); insert() } }} />
        <button type="button" onClick={insert}>Apply</button>
        {panel === 'Link' && active.link && <button type="button" onClick={() => {
          focus().extendMarkRange('link').unsetLink().run()
          close()
        }}>Remove link</button>}
        {error && <span role="alert">{error}</span>}
      </>}
      {tool('Close', <X />, close)}
    </div>}
  </div>
}

// The parent keys the editor by note ID so undo and pending uploads cannot cross notes.
export default function RichTextEditor({ spell="On", content, onChange, mediaBase, readOnly = false }: Props) {
  const extensions = useMemo(() => [...noteExtensions,mediaNode(mediaBase)], [mediaBase])
  const last = useRef<NoteContent>(content)
  const [dragging, setDragging] = useState(false)
  const editor = useEditor({
    extensions,
    content: normalizeNoteContent(content),
    editable: !readOnly,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: { attributes: { spellcheck:spell==='On'?'true':'false', 'aria-label': 'Note body', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: ({ editor }) => {
      if (readOnly) return
      last.current = editor.getJSON()
      onChange(last.current)
    },
  }, [mediaBase,readOnly,spell])
  const media = useMediaUpload(editor,mediaBase)
  useEffect(() => {
    if (editor && last.current !== content) {
      last.current = content
      editor.commands.setContent(normalizeNoteContent(content), { emitUpdate: false })
    }
  }, [editor,content])

  if (!editor) return null
  return <div className="rich-editor">
    {!readOnly && <Toolbar editor={editor} media={media} />}
    <div className={'nn-drop' + (dragging ? ' nn-over' : '')}
      onPasteCapture={event => {
        if (readOnly || !event.clipboardData.files.length) return
        event.preventDefault()
        event.stopPropagation()
        void media.upload(event.clipboardData.files)
      }}
      onDragOverCapture={event => {
        if (readOnly || !event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'copy'
        setDragging(true)
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false)
      }}
      onDropCapture={event => {
        setDragging(false)
        if (readOnly || !event.dataTransfer.files.length) return
        event.preventDefault()
        event.stopPropagation()
        void media.upload(event.dataTransfer.files,{left:event.clientX,top:event.clientY})
      }}>
      <EditorContent editor={editor} className="note-page-editor" />
    </div>
  </div>
}
