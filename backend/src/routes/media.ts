import type { FastifyInstance } from 'fastify'
import type { AttachmentStorage } from '../attachments/storage.js'
import { mediaId, singleRange } from '../attachments/media.js'
import { withRequestSession, handleAuthError } from './security.js'

type Route = { Params: { workspaceId: string; noteId: string; attachmentId: string } }
type FileRow = { storage_key: string; size_bytes: number; media_type: 'image/webp' | 'video/mp4' }

export function registerMedia(app: FastifyInstance, storage: AttachmentStorage | null) {
  app.get<Route>('/api/workspaces/:workspaceId/notes/:noteId/attachments/:attachmentId/media',
    async (request, reply) => {
      const { workspaceId, noteId, attachmentId } = request.params
      reply.header('Cache-Control', 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .header('Cross-Origin-Resource-Policy','same-origin')
      const missing = () => reply.code(404).send({ error: 'Media not found' })
      if (![workspaceId,noteId,attachmentId].every(v => mediaId.test(v))) return missing()
      let row: FileRow | undefined
      try {
        row = await withRequestSession(request, async client => {
          const result = await client.query<FileRow>(
            `SELECT a.storage_key, a.size_bytes, a.media_type
             FROM public.notes n JOIN public.note_attachments na
               ON n.workspace_id=na.workspace_id AND n.id=na.note_id
             JOIN public.attachments a
               ON a.workspace_id=na.workspace_id AND a.id=na.attachment_id
             WHERE n.workspace_id=$1 AND n.id=$2 AND a.id=$3 AND a.status='ready'
             AND ((a.kind='image' AND a.media_type='image/webp')
               OR (a.kind='video' AND a.media_type='video/mp4')) LIMIT 1`,
            [workspaceId,noteId,attachmentId])
          return result.rows[0]
        })
      } catch (error) { return handleAuthError(error, reply) }
      if (!row) return missing()
      if (!storage) return reply.code(503).send({error:'Storage unavailable'})
      const size = row.size_bytes
      reply.header('Accept-Ranges','bytes')
      const range = request.method === 'GET' && !request.headers['if-range'] ? request.headers.range : undefined
      const slice = range === undefined ? { start:0, end:size - 1 } : singleRange(range,size)
      if (!slice) return reply.code(416).header('Content-Range',`bytes */${size}`).send()
      const handle = await storage.openObject(row.storage_key).catch(() => null)
      if (!handle) return missing()
      let streaming = false
      try {
        if ((await handle.stat()).size !== size) return missing()
        if (range !== undefined) reply.code(206).header('Content-Range',`bytes ${slice.start}-${slice.end}/${size}`)
        reply.type(row.media_type).header('Content-Length', slice.end - slice.start + 1)
        if (request.method === 'HEAD') return reply.send()
        const stream = handle.createReadStream({...slice,autoClose:true})
        streaming = true
        reply.raw.once('close', () => stream.destroy())
        if (reply.raw.destroyed) stream.destroy()
        return reply.send(stream)
      } finally {
        if (!streaming) await handle.close()
      }
    })
}
