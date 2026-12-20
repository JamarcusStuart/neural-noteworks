export type ByteSlice = { start: number; end: number }
export function singleRange(value: string, size: number): ByteSlice | null {
  const match = /^bytes=(\d{0,16})-(\d{0,16})$/i.exec(value.trim())
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start <= end && start >= 0 && start < size ? {start, end} : null
}

export const mediaId = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i
const integer = (v: unknown, low: number, high: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && low <= v && v <= high

export function validMedia(a: Record<string,unknown>): boolean {
  return Object.keys(a).every(k => ['attachmentId','kind','width','x','gap','alt','floatY'].includes(k)) &&
    typeof a.attachmentId === 'string' && mediaId.test(a.attachmentId) &&
    (a.kind === 'image' || a.kind === 'video') && typeof a.alt === 'string' && a.alt.length <= 500 &&
    (a.floatY == null || integer(a.floatY,0,100000)) &&
    integer(a.width,15,100) && integer(a.x,0,100 - a.width) && integer(a.gap,0,800)
}

// Called only after structural validation. Include media inside lists and quotes.
export function references(doc: unknown): Map<string,string> {
  const refs = new Map<string,string>()
  function visit(value: unknown) {
    if (!value || typeof value !== 'object') return
    const node = value as { type?: string; attrs?: { attachmentId: string; kind: string }; content?: unknown[] }
    if (node.type === 'noteMedia' && node.attrs) {
      const {attachmentId,kind} = node.attrs
      const key = attachmentId.toLowerCase()
      refs.set(key, refs.has(key) && refs.get(key) !== kind ? 'conflict' : kind)
    }
    node.content?.forEach(visit)
  }
  visit(doc)
  return refs
}
