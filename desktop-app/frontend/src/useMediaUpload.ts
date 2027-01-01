import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { TextSelection, type Transaction } from '@tiptap/pm/state'

export const acceptMedia = 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm'
const maxSize = 25 * 1024 * 1024
let activeUploads = 0
export function hasActiveMediaUploads() { return activeUploads > 0 }
function kindOf(file: File) {
  if (/^image\/(jpeg|png|webp)$/.test(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name)) return 'image'
  if (/^video\/(mp4|quicktime|webm)$/.test(file.type) || /\.(mp4|mov|webm)$/i.test(file.name)) return 'video'
  throw new Error('Choose JPEG, PNG, WebP, MP4, MOV or WebM.')
}

export function useMediaUpload(editor: Editor | null, base: string) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const running = useRef<AbortController | null>(null)
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (running.current) event.preventDefault()
    }
    window.addEventListener('beforeunload',guard)
    return () => {
      running.current?.abort()
      window.removeEventListener('beforeunload',guard)
    }
  },[editor, base])

  async function upload(list: FileList, drop?: {left:number;top:number}) {
    if(base.startsWith('/api/friends/')){setError('Add this note to your workspace to upload files.');return}
    const files = Array.from(list)
    if (!editor || !editor.isEditable || !files.length) return
    if (running.current) {
      setError('An upload is already running. Wait for it to finish before adding more.')
      return
    }
    setError('')
    const controller = new AbortController()
    running.current = controller
    const { view, state } = editor
    const hit = drop && view.posAtCoords(drop)
    const point = hit ? state.doc.resolve(hit.pos) : state.selection.$from
    // A float can wrap only the text that follows its anchor.
    const paragraph = point.depth && point.node(1).type.name === 'paragraph'
    let pos = point.depth ? (paragraph ? point.before(1) : point.after(1)) : point.pos
    const initialSelection = state.selection
    const map = ({ transaction }: {transaction: Transaction}) => {
      pos = transaction.mapping.map(pos, 1)
    }
    editor.on('transaction', map)
    activeUploads++
    let completed = 0
    try {
      for (const file of files) {
        const kind = kindOf(file)
        if (!file.size || file.size > maxSize) throw new Error('Choose a nonempty file up to 25 MiB.')
        setMessage(`Uploading ${completed+1} of ${files.length} · ${file.name}`)
        const form = new FormData()
        form.append('file', file, file.name || kind)
        const res = await fetch(base + (kind === 'video' ? '?kind=video' : ''), {
          method:'POST', credentials:'same-origin', body:form, signal:controller.signal,
        })
        const body = await res.json().catch(() => null)
        if (!res.ok) {
          if (res.status === 422 && kind === 'video') throw new Error('Video could not be converted. Try a shorter MP4 clip up to 90 seconds.')
          if (res.status === 413) throw new Error('Upload too large. Maximum input size is 25 MiB.')
          throw new Error(body?.error || 'Upload failed (' + res.status + ').')
        }
        if (controller.signal.aborted || editor.isDestroyed || !editor.isEditable) return
        if (body?.attachment?.kind !== kind || typeof body.attachment.id !== 'string') {
          throw new Error('Unexpected upload response.')
        }
        const doc = editor.state.doc
        const anchor = doc.resolve(pos)
        if (anchor.depth) pos = anchor.after(1)
        const type = editor.schema.nodes.noteMedia
        if (!type) throw new Error('Media support is unavailable.')
        const block = type.create({
          attachmentId:body.attachment.id, kind, alt:file.name.slice(0, 240),
          width:44, x:0, gap:0,
        })
        const tr = editor.state.tr.insert(pos,block)
        const after = pos + block.nodeSize
        if (tr.doc.nodeAt(after)?.type.name !== 'paragraph') {
          const paragraphType = editor.schema.nodes.paragraph
          if (paragraphType) tr.insert(after,paragraphType.create())
        }
        const startTyping = editor.state.selection.eq(initialSelection) &&
          tr.doc.nodeAt(after)?.content.size === 0 &&
          tr.doc.nodeAt(after)?.type.name === 'paragraph'
        if (startTyping) {
          tr.setSelection(TextSelection.create(tr.doc,after+1))
        }
        view.dispatch(tr)
        if (startTyping && !drop && !editor.isDestroyed) view.focus()
        // Keep a separate editable line after each file in a multi-file upload.
        pos = after + (editor.state.doc.nodeAt(after)?.nodeSize ?? 0)
        completed++
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        const reason = cause instanceof Error ? cause.message : 'Upload failed.'
        setError(`${completed} of ${files.length} added. ${reason}`)
      }
    } finally {
      activeUploads--
      editor.off('transaction',map)
      if (running.current === controller) {
        running.current = null
        setMessage('')
      }
    }
  }
  return { message, error, upload, dismiss: () => setError(''), cancel: () => running.current?.abort() }
}
