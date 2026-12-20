import { registerMedia } from './media.js'
import { createHash } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { FileHandle } from 'node:fs/promises'
import {
  BrokerError,
  processImageFile,
  processVideoFile,
  validatePdfFile
} from '../attachments/broker-client.js'
import {
  type AttachmentStorage,
  type StoredAttachment,
  type TemporaryAttachment
} from '../attachments/storage.js'
import { sanitizeAttachmentFilename } from '../attachments/filename.js'
import {
  handleAuthError,
  requireTrustedOrigin,
  withRequestSession
} from './security.js'

const MAX_UPLOAD_SIZE = 25 * 1024 * 1024
const MAX_BODY_SIZE = 26 * 1024 * 1024
const DEFAULT_NOTE_COLOR = '#8B7CFF'
const EMPTY_NOTE_CONTENT = {
  type: 'doc',
  content: [{ type: 'paragraph' }]
}

const workspaceParams = {
  workspaceId: /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
}

export interface AttachmentRouteOptions {
  storage: AttachmentStorage | null
  brokerSocketPath: string | null
  processImage?: typeof processImageFile
  validatePdf?: typeof validatePdfFile
}

interface IncomingUpload {
  temporary: TemporaryAttachment
  originalName: string
  sizeBytes: number
  sha256: string
}

class UploadError extends Error {
  constructor(
    message: string,
    readonly statusCode: number
  ) {
    super(message)
    this.name = 'UploadError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && workspaceParams.workspaceId.test(value)
}

async function writeAll(
  handle: FileHandle,
  data: Buffer
): Promise<void> {
  let offset = 0

  while (offset < data.length) {
    const result = await handle.write(
      data,
      offset,
      data.length - offset,
      null
    )

    if (result.bytesWritten <= 0) {
      throw new Error('Could not complete attachment write')
    }

    offset += result.bytesWritten
  }
}

async function readUpload(
  request: FastifyRequest,
  storage: AttachmentStorage
): Promise<IncomingUpload> {
  let temporary: TemporaryAttachment | undefined

  try {
    const part = await request.file()

    if (!part) {
      throw new UploadError('A file is required', 400)
    }

    let originalName: string

    try {
      originalName = sanitizeAttachmentFilename(part.filename)
    } catch {
      throw new UploadError('Invalid attachment filename', 400)
    }

    temporary = await storage.createTemporary()

    const hash = createHash('sha256')
    let sizeBytes = 0

    for await (const chunk of part.file) {
      const data = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk)

      sizeBytes += data.length

      if (sizeBytes > MAX_UPLOAD_SIZE) {
        throw new UploadError('Attachment exceeds the size limit', 413)
      }

      hash.update(data)
      await writeAll(temporary.handle, data)
    }

    if (part.file.truncated) {
      throw new UploadError('Attachment exceeds the size limit', 413)
    }

    if (sizeBytes === 0) {
      throw new UploadError('Attachment is empty', 400)
    }

    return {
      temporary,
      originalName,
      sizeBytes,
      sha256: hash.digest('hex')
    }
  } catch (error) {
    if (temporary) {
      try {
        await storage.removeTemporary(temporary)
      } catch (cleanupError) {
        request.log.error(
          { err: cleanupError },
          'Could not clean up temporary attachment'
        )
      }
    }

    throw error
  }
}

async function writeBufferToTemporary(
  storage: AttachmentStorage,
  data: Buffer
): Promise<TemporaryAttachment> {
  const temporary = await storage.createTemporary()

  try {
    await writeAll(temporary.handle, data)
    return temporary
  } catch (error) {
    await storage.removeTemporary(temporary).catch(() => undefined)
    throw error
  }
}

async function reconcileCommittedObject(
  request: FastifyRequest,
  storage: AttachmentStorage,
  storageKey: string
): Promise<void> {
  try {
    const exists = await withRequestSession(request, async (client) => {
      const result = await client.query(
        `SELECT id
         FROM public.attachments
         WHERE storage_key = $1
         LIMIT 1`,
        [storageKey]
      )

      return result.rows.length > 0
    })

    if (exists) {
      return
    }

    await storage.removeObject(storageKey)
  } catch (error) {
    request.log.error(
      { err: error, storageKey },
      'Attachment object requires storage reconciliation'
    )
  }
}

async function commitAndPersist<T>(
  request: FastifyRequest,
  storage: AttachmentStorage,
  temporary: TemporaryAttachment,
  persist: (stored: StoredAttachment) => Promise<T>
): Promise<T> {
  const stored = await storage.commitTemporary(temporary)

  try {
    return await persist(stored)
  } catch (error) {
    await reconcileCommittedObject(request, storage, stored.key)
    throw error
  }
}

function sendUploadError(
  request: FastifyRequest,
  reply: {
    code(statusCode: number): {
      send(payload: { error: string }): unknown
    }
  },
  error: unknown
): unknown {
  if (isRecord(error) && error.code === 'P7501') {
    return reply.code(413).send({ error: 'Attachment storage limit reached. Free space or contact an administrator.' })
  }
  if (error instanceof UploadError) {
    return reply.code(error.statusCode).send({ error: error.message })
  }

  if (error instanceof BrokerError) {
    if (error.statusCode === 422) {
      return reply.code(422).send({ error: 'Invalid attachment file' })
    }

    if (error.statusCode === 413) {
      return reply.code(413).send({ error: 'Attachment exceeds the size limit' })
    }

    return reply.code(503).send({ error: 'Attachment validation is unavailable' })
  }

  if (
    isRecord(error) &&
    typeof error.statusCode === 'number' &&
    error.statusCode >= 400 &&
    error.statusCode < 500
  ) {
    const statusCode = error.statusCode === 413 ? 413 : 400
    const message = statusCode === 413
      ? 'Attachment exceeds the size limit'
      : 'Invalid multipart upload'

    return reply.code(statusCode).send({ error: message })
  }

  request.log.error({ err: error }, 'Attachment upload failed')
  return reply.code(500).send({ error: 'Attachment upload failed' })
}

export async function registerAttachmentRoutes(
  app: FastifyInstance,
  options: AttachmentRouteOptions
): Promise<void> {
  registerMedia(app, options.storage)
  app.post('/api/workspaces/:workspaceId/notes/:noteId/attachments', {
    bodyLimit: MAX_BODY_SIZE,
    onRequest: requireTrustedOrigin
  }, async (request, reply) => {
    const params = request.params

    if (
      !isRecord(params) ||
      !isUuid(params.workspaceId) ||
      !isUuid(params.noteId)
    ) {
      return reply.code(400).send({ error: 'Invalid attachment target' })
    }

    try {
      const authorized = await withRequestSession(request, async (client) => {
        const result = await client.query(
          `SELECT id
           FROM public.notes
           WHERE workspace_id = $1 AND id = $2
           LIMIT 1`,
          [params.workspaceId, params.noteId]
        )

        return result.rows.length > 0
      })

      if (!authorized) {
        return reply.code(404).send({ error: 'Note not found' })
      }

      if (!options.storage || !options.brokerSocketPath) {
        return reply.code(503).send({
          error: 'Attachment uploads are unavailable'
        })
      }

      const video = isRecord(request.query) && request.query.kind === 'video'
      const upload = await readUpload(request, options.storage)
      let storedTemporary = upload.temporary

      try {
        const processFile = video ? processVideoFile : (options.processImage ?? processImageFile)
        const processed = await processFile(
          options.brokerSocketPath,
          upload.temporary.path,
          upload.sizeBytes
        )

        if (
          processed.mediaType !== (video ? 'video/mp4' : 'image/webp') ||
          processed.sizeBytes !== processed.data.length ||
          processed.sizeBytes <= 0 ||
          processed.sizeBytes > (video ? 24 : 20) * 1024 * 1024
        ) {
          throw new Error('Invalid processed media result')
        }

        const normalizedTemporary = await writeBufferToTemporary(
          options.storage,
          processed.data
        )

        try {
          await options.storage.removeTemporary(upload.temporary)
        } catch (error) {
          await options.storage.removeTemporary(normalizedTemporary)
            .catch(() => undefined)
          throw error
        }

        storedTemporary = normalizedTemporary

        const storedHash = createHash('sha256')
          .update(processed.data)
          .digest('hex')

        const result = await commitAndPersist(
          request,
          options.storage,
          storedTemporary,
          async (stored) => {
            return withRequestSession(request, async (client) => {
              const note = await client.query(
                `SELECT id
                 FROM public.notes
                 WHERE workspace_id = $1 AND id = $2
                 LIMIT 1`,
                [params.workspaceId, params.noteId]
              )

              if (note.rows.length === 0) {
                throw new UploadError('Note not found', 404)
              }

              const attachment = await client.query(
                `INSERT INTO public.attachments
                   (workspace_id, storage_key, original_name, kind,
                    media_type, size_bytes, sha256)
                 VALUES ($1, $2, $3, $6, $7, $4, $5)
                 RETURNING id, workspace_id AS "workspaceId",
                           original_name AS "originalName", kind,
                           media_type AS "mediaType",
                           size_bytes AS "sizeBytes", sha256, status,
                           created_at AS "createdAt"`,
                [
                  params.workspaceId,
                  stored.key,
                  upload.originalName,
                  processed.sizeBytes,
                  storedHash,
                  video ? 'video' : 'image',
                  processed.mediaType
                ]
              )

              const attachmentRow = attachment.rows[0]

              if (!attachmentRow) {
                throw new Error('Attachment insert returned no row')
              }

              await client.query(
                `INSERT INTO public.note_attachments
                   (workspace_id, note_id, attachment_id)
                 VALUES ($1, $2, $3)`,
                [
                  params.workspaceId,
                  params.noteId,
                  attachmentRow.id
                ]
              )

              return attachmentRow
            })
          }
        )

        return reply.code(201).send({
          attachment: result,
          [video ? 'video' : 'image']: {
            width: processed.width,
            height: processed.height
          }
        })
      } finally {
        await options.storage.removeTemporary(upload.temporary)
          .catch((error) => {
            request.log.error(
              { err: error },
              'Could not clean up original media upload'
            )
          })

        if (storedTemporary !== upload.temporary) {
          await options.storage.removeTemporary(storedTemporary)
            .catch((error) => {
              request.log.error(
                { err: error },
                'Could not clean up normalized media temporary file'
              )
            })
        }
      }
    } catch (error) {
      if (error instanceof UploadError && error.statusCode === 404) {
        return reply.code(404).send({ error: 'Note not found' })
      }

      if (isRecord(error) && error.name === 'UnauthorizedError') {
        return handleAuthError(error, reply)
      }

      return sendUploadError(request, reply, error)
    }
  })

  app.post('/api/workspaces/:workspaceId/attachments/pdf', {
    bodyLimit: MAX_BODY_SIZE,
    onRequest: requireTrustedOrigin
  }, async (request, reply) => {
    const params = request.params

    if (!isRecord(params) || !isUuid(params.workspaceId)) {
      return reply.code(400).send({ error: 'Invalid workspace ID' })
    }

    try {
      const authorized = await withRequestSession(request, async (client) => {
        const result = await client.query(
          `SELECT id
           FROM public.workspaces
           WHERE id = $1
           LIMIT 1`,
          [params.workspaceId]
        )

        return result.rows.length > 0
      })

      if (!authorized) {
        return reply.code(404).send({ error: 'Workspace not found' })
      }

      if (!options.storage || !options.brokerSocketPath) {
        return reply.code(503).send({
          error: 'Attachment uploads are unavailable'
        })
      }

      const upload = await readUpload(request, options.storage)

      try {
        const validation = await (options.validatePdf ?? validatePdfFile)(
          options.brokerSocketPath,
          upload.temporary.path,
          upload.sizeBytes
        )

        if (
          validation.status !== 'validated' ||
          validation.expectedSize !== upload.sizeBytes
        ) {
          throw new Error('Invalid PDF validation result')
        }

        const result = await commitAndPersist(
          request,
          options.storage,
          upload.temporary,
          async (stored) => {
            return withRequestSession(request, async (client) => {
              const workspace = await client.query(
                `SELECT id
                 FROM public.workspaces
                 WHERE id = $1
                 LIMIT 1`,
                [params.workspaceId]
              )

              if (workspace.rows.length === 0) {
                throw new UploadError('Workspace not found', 404)
              }

              const noteResult = await client.query(
                `INSERT INTO public.notes
                   (workspace_id, folder_id, title, color, content)
                 VALUES ($1, NULL, $2, $3, $4::jsonb)
                 RETURNING id, workspace_id AS "workspaceId",
                           folder_id AS "folderId", title, color, content,
                           created_at AS "createdAt",
                           updated_at AS "updatedAt"`,
                [
                  params.workspaceId,
                  upload.originalName,
                  DEFAULT_NOTE_COLOR,
                  JSON.stringify(EMPTY_NOTE_CONTENT)
                ]
              )

              const note = noteResult.rows[0]

              if (!note) {
                throw new Error('Note insert returned no row')
              }

              const attachmentResult = await client.query(
                `INSERT INTO public.attachments
                   (workspace_id, storage_key, original_name, kind,
                    media_type, size_bytes, sha256)
                 VALUES ($1, $2, $3, 'pdf', 'application/pdf', $4, $5)
                 RETURNING id, workspace_id AS "workspaceId",
                           original_name AS "originalName", kind,
                           media_type AS "mediaType",
                           size_bytes AS "sizeBytes", sha256, status,
                           created_at AS "createdAt"`,
                [
                  params.workspaceId,
                  stored.key,
                  upload.originalName,
                  upload.sizeBytes,
                  upload.sha256
                ]
              )

              const attachment = attachmentResult.rows[0]

              if (!attachment) {
                throw new Error('Attachment insert returned no row')
              }

              await client.query(
                `INSERT INTO public.note_attachments
                   (workspace_id, note_id, attachment_id)
                 VALUES ($1, $2, $3)`,
                [
                  params.workspaceId,
                  note.id,
                  attachment.id
                ]
              )

              return { note, attachment }
            })
          }
        )

        return reply.code(201).send({
          note: result.note,
          attachment: result.attachment,
          pdf: {
            pages: validation.pages,
            operators: validation.operators
          }
        })
      } finally {
        await options.storage.removeTemporary(upload.temporary)
          .catch((error) => {
            request.log.error(
              { err: error },
              'Could not clean up PDF upload temporary file'
            )
          })
      }
    } catch (error) {
      if (error instanceof UploadError && error.statusCode === 404) {
        return reply.code(404).send({ error: 'Workspace not found' })
      }

      if (isRecord(error) && error.name === 'UnauthorizedError') {
        return handleAuthError(error, reply)
      }

      return sendUploadError(request, reply, error)
    }
  })
}
