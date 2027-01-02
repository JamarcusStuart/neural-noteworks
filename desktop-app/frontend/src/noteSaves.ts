import type { NoteContent } from './noteContent'

type Change = { content?: NoteContent; title?: string }
type State = { status: 'saving' | 'error' | 'saved'; message: string }
type Write = (change: Change) => Promise<void>
type Item = {
  pending?: Change
  timer?: ReturnType<typeof setTimeout>
  deadline?: ReturnType<typeof setTimeout>
  writing?: Promise<void>
  error?: string
  write: Write
}

// Never supersede a queued title with a body-only PATCH or vice versa.
export class NoteSaves {
  private readonly jobs = new Map<string,Item>()
  private readonly notify: (id:string,state:State) => void
  constructor(notify: (id:string,state:State) => void) { this.notify = notify }
  get dirty() { return this.jobs.size > 0 }
  private stopTimers(item: Item) {
    clearTimeout(item.timer)
    clearTimeout(item.deadline)
    delete item.timer
    delete item.deadline
  }
  enqueue(id:string, change: Change, write: Write) {
    const item: Item = this.jobs.get(id) ?? {write}
    const announce = !this.jobs.has(id) || !!item.error
    this.jobs.set(id,item)
    delete item.error
    item.pending = { ...item.pending, ...change }
    if (announce) this.notify(id,{status:'saving',message:''})
    clearTimeout(item.timer)
    item.timer = setTimeout(() => { void this.flush(id) }, 550)
    item.deadline ??= setTimeout(() => { void this.flush(id) }, 2000)
  }
  async flush(id:string, retry = false): Promise<boolean> {
    const item = this.jobs.get(id)
    if (!item) return true
    if (item.error && !retry) return false
    if (item.error) {
      delete item.error
      this.notify(id,{status:'saving',message:''})
    }
    this.stopTimers(item)
    while (this.jobs.get(id) === item) {
      if (item.writing) {
        await item.writing
        continue
      }
      if (item.error) return false
      const patch = item.pending
      if (!patch) {
        this.jobs.delete(id)
        this.notify(id,{status:'saved',message:''})
        return true
      }
      this.stopTimers(item)
      delete item.pending
      item.writing = Promise.resolve().then(() => item.write(patch)).catch((error: unknown) => {
        const newer = item.pending
        item.pending = { ...patch, ...newer }
        if (!newer) {
          item.error = (error instanceof Error && error.message) || 'Could not save note'
          this.notify(id,{status:'error',message:item.error})
        }
      }).finally(() => { delete item.writing })
      await item.writing
      // More typing during a network request still gets a quiet period.
      if (item.timer && !retry) return !item.error
    }
    return true
  }
  flushAll() { for (const id of this.jobs.keys()) void this.flush(id) }

  async flushBeforeSwitch(): Promise<boolean> {
    const results = await Promise.all([...this.jobs.keys()].map(id => this.flush(id, true)))
    return results.every(Boolean) && !this.dirty
  }
}
