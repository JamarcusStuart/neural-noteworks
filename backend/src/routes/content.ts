import { references } from '../attachments/media.js'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { noteContentSchema } from '../note-content.js'
import { handleAuthError, requireTrustedOrigin, withRequestSession } from './security.js'

const workspaceParams = z.object({
  workspaceId: z.string().uuid()
})

const itemParams = z.object({
  workspaceId: z.string().uuid(),
  id: z.string().uuid()
})

const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/)

const folderCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  color: colorSchema.default('#83def4'),
  parentId: z.null().optional()
}).strict()

const folderUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  color: colorSchema.optional(),
  parentId: z.null().optional()
}).strict().refine((value) => Object.keys(value).length > 0)

const noteCreateSchema = z.object({
  title: z.string().trim().min(1).max(500).default('Untitled'),
  color: colorSchema.default('#8B7CFF'),
  content: noteContentSchema.default({ type: 'doc', content: [{ type: 'paragraph' }] }),
  folderId: z.string().uuid().nullable().optional()
}).strict()

const noteUpdateSchema = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  color: colorSchema.optional(),
  content: noteContentSchema.optional(),
  folderId: z.string().uuid().nullable().optional()
}).strict().refine((value) => Object.keys(value).length > 0)

export async function registerContentRoutes(
  app: FastifyInstance
): Promise<void> {
  app.get('/api/workspaces/:workspaceId/folders', async (request, reply) => {
    const params = workspaceParams.safeParse(request.params)
    if (!params.success) return reply.code(400).send({ error: 'Invalid workspace ID' })

    try {
      const rows = await withRequestSession(request, async (client) => {
        const result = await client.query(
          `SELECT id, workspace_id AS "workspaceId", parent_id AS "parentId",
                  name, color, created_at AS "createdAt", updated_at AS "updatedAt"
           FROM public.folders
           WHERE workspace_id = $1
           ORDER BY created_at ASC`,
          [params.data.workspaceId]
        )
        return result.rows
      })
      return reply.send({ folders: rows })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.post('/api/workspaces/:workspaceId/folders', {
    onRequest: requireTrustedOrigin
  }, async (request, reply) => {
    const params = workspaceParams.safeParse(request.params)
    const body = folderCreateSchema.safeParse(request.body)
    if (!params.success || !body.success) {
      return reply.code(400).send({ error: 'Invalid folder data' })
    }

    try {
      const result = await withRequestSession(request, async (client) => {
        return client.query(
          `INSERT INTO public.folders (workspace_id, parent_id, name, color)
           VALUES ($1, $2, $3, $4)
           RETURNING id, workspace_id AS "workspaceId", parent_id AS "parentId",
                     name, color, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [
            params.data.workspaceId,
            body.data.parentId ?? null,
            body.data.name,
            body.data.color
          ]
        )
      })
      return reply.code(201).send({ folder: result.rows[0] })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.patch('/api/workspaces/:workspaceId/folders/:id', {
    onRequest: requireTrustedOrigin
  }, async (request, reply) => {
    const params = itemParams.safeParse(request.params)
    const body = folderUpdateSchema.safeParse(request.body)
    if (!params.success || !body.success) {
      return reply.code(400).send({ error: 'Invalid folder update' })
    }

    try {
      const result = await withRequestSession(request, async (client) => {
        return client.query(
          `UPDATE public.folders
           SET name = COALESCE($1, name),
               color = COALESCE($2, color),
               parent_id = CASE WHEN $3::boolean THEN $4::uuid ELSE parent_id END,
               updated_at = now()
           WHERE workspace_id = $5 AND id = $6
           RETURNING id, workspace_id AS "workspaceId", parent_id AS "parentId",
                     name, color, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [
            body.data.name ?? null,
            body.data.color ?? null,
            Object.hasOwn(body.data, 'parentId'),
            body.data.parentId ?? null,
            params.data.workspaceId,
            params.data.id
          ]
        )
      })

      if (result.rows.length === 0) {
        return reply.code(404).send({ error: 'Folder not found' })
      }
      return reply.send({ folder: result.rows[0] })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })
}

export async function registerNoteRoutes(
  app: FastifyInstance
): Promise<void> {
  app.get('/api/workspaces/:workspaceId/notes', async (request, reply) => {
    const params = workspaceParams.safeParse(request.params)
    if (!params.success) return reply.code(400).send({ error: 'Invalid workspace ID' })

    try {
      const rows = await withRequestSession(request, async (client) => {
        const result = await client.query(
          `SELECT id, workspace_id AS "workspaceId", folder_id AS "folderId",
                  title, color, content, created_at AS "createdAt",
                  updated_at AS "updatedAt"
           FROM public.notes
           WHERE workspace_id = $1
           ORDER BY updated_at DESC`,
          [params.data.workspaceId]
        )
        return result.rows
      })
      return reply.send({ notes: rows })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.post('/api/workspaces/:workspaceId/notes', {
    onRequest: requireTrustedOrigin
  }, async (request, reply) => {
    const params = workspaceParams.safeParse(request.params)
    const body = noteCreateSchema.safeParse(request.body)
    if (!params.success || !body.success || references(body.data.content).size > 0) {
      return reply.code(400).send({ error: 'Invalid note data' })
    }

    try {
      const result = await withRequestSession(request, async (client) => {
        return client.query(
          `INSERT INTO public.notes
             (workspace_id, folder_id, title, color, content)
           VALUES ($1, $2, $3, $4, $5::jsonb)
           RETURNING id, workspace_id AS "workspaceId",
                     folder_id AS "folderId", title, color, content,
                     created_at AS "createdAt", updated_at AS "updatedAt"`,
          [
            params.data.workspaceId,
            body.data.folderId ?? null,
            body.data.title,
            body.data.color,
            JSON.stringify(body.data.content)
          ]
        )
      })
      return reply.code(201).send({ note: result.rows[0] })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.patch('/api/workspaces/:workspaceId/notes/:id', {
    onRequest: requireTrustedOrigin
  }, async (request, reply) => {
    const params = itemParams.safeParse(request.params)
    const body = noteUpdateSchema.safeParse(request.body)
    if (!params.success || !body.success) {
      return reply.code(400).send({ error: 'Invalid note update' })
    }

    try {
      const result = await withRequestSession(request, async (client) => {
        const refs = references(body.data.content)
        if (refs.size) {
          const linked = await client.query<{id:string; kind:string}>(
            `SELECT a.id, a.kind FROM public.attachments a JOIN public.note_attachments na
             ON a.workspace_id=na.workspace_id AND a.id=na.attachment_id
             WHERE na.workspace_id=$1 AND na.note_id=$2 AND a.id=ANY($3::uuid[])
             AND a.status='ready' AND a.kind IN ('image','video')`,
            [params.data.workspaceId, params.data.id, [...refs.keys()]])
          if (linked.rows.length !== refs.size || linked.rows.some(r => refs.get(r.id) !== r.kind)) {
            return null
          }
        }
        const fields: string[] = []
        const values: unknown[] = []

        if (body.data.title !== undefined) {
          values.push(body.data.title)
          fields.push(`title = $${values.length}`)
        }
        if (body.data.color !== undefined) {
          values.push(body.data.color)
          fields.push(`color = $${values.length}`)
        }
        if (Object.hasOwn(body.data, 'folderId')) {
          values.push(body.data.folderId ?? null)
          fields.push(`folder_id = $${values.length}`)
        }
        if (body.data.content !== undefined) {
          values.push(JSON.stringify(body.data.content))
          fields.push(`content = $${values.length}::jsonb`)
        }

        values.push(params.data.workspaceId, params.data.id)

        return client.query(
          `UPDATE public.notes
           SET ${fields.join(', ')}, updated_at = now()
           WHERE workspace_id = $${values.length - 1}
             AND id = $${values.length}
           RETURNING id, workspace_id AS "workspaceId",
                     folder_id AS "folderId", title, color, content,
                     created_at AS "createdAt", updated_at AS "updatedAt"`,
          values
        )
      })

      if (!result) return reply.code(400).send({ error: 'Media is not attached to this note' })
      if (result.rows.length === 0) {
        return reply.code(404).send({ error: 'Note not found' })
      }
      return reply.send({ note: result.rows[0] })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.delete('/api/workspaces/:workspaceId/notes/:id', {
    onRequest: requireTrustedOrigin
  }, async (request, reply) => {
    const params = itemParams.safeParse(request.params)
    if (!params.success) {
      return reply.code(400).send({ error: 'Invalid note ID' })
    }

    try {
      const result = await withRequestSession(request, async (client) => {
        return client.query(
          `DELETE FROM public.notes
           WHERE workspace_id = $1 AND id = $2
           RETURNING id`,
          [params.data.workspaceId, params.data.id]
        )
      })

      if (result.rows.length === 0) {
        return reply.code(404).send({ error: 'Note not found' })
      }
      return reply.send({ deleted: true })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.get('/api/workspaces/:workspaceId/links', async (request, reply) => {
    const params = workspaceParams.safeParse(request.params)
    if (!params.success) {
      return reply.code(400).send({ error: 'Invalid workspace ID' })
    }

    try {
      const rows = await withRequestSession(request, async (client) => {
        const result = await client.query(
          `SELECT id, workspace_id AS "workspaceId",
                  source_note_id AS source, target_note_id AS target,
                  created_at AS "createdAt"
           FROM public.note_links
           WHERE workspace_id = $1
           ORDER BY created_at ASC`,
          [params.data.workspaceId]
        )
        return result.rows
      })
      return reply.send({ links: rows })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.post('/api/workspaces/:workspaceId/links', {
    onRequest: requireTrustedOrigin
  }, async (request, reply) => {
    const params = workspaceParams.safeParse(request.params)
    const body = z.object({
      sourceId: z.string().uuid(),
      targetId: z.string().uuid()
    }).strict().safeParse(request.body)

    if (!params.success || !body.success) {
      return reply.code(400).send({ error: 'Invalid link data' })
    }
    if (body.data.sourceId === body.data.targetId) {
      return reply.code(400).send({ error: 'A note cannot link to itself' })
    }

    try {
      const result = await withRequestSession(request, async (client) => {
        const { workspaceId } = params.data
        const { sourceId, targetId } = body.data

        const notes = await client.query(
          `SELECT id FROM public.notes
           WHERE workspace_id = $1 AND id = ANY($2::uuid[])`,
          [workspaceId, [sourceId, targetId]]
        )

        if (notes.rows.length !== 2) {
          return { invalid: true as const }
        }

        const [source, target] =
          sourceId < targetId ? [sourceId, targetId] : [targetId, sourceId]

        const existing = await client.query(
          `SELECT id, workspace_id AS "workspaceId",
                  source_note_id AS source, target_note_id AS target,
                  created_at AS "createdAt"
           FROM public.note_links
           WHERE workspace_id = $1
             AND ((source_note_id = $2 AND target_note_id = $3)
               OR (source_note_id = $3 AND target_note_id = $2))
           LIMIT 1`,
          [workspaceId, sourceId, targetId]
        )

        if (existing.rows.length > 0) {
          return { link: existing.rows[0], created: false }
        }

        const inserted = await client.query(
          `INSERT INTO public.note_links
             (workspace_id, source_note_id, target_note_id)
           VALUES ($1, $2, $3)
           ON CONFLICT (source_note_id, target_note_id) DO NOTHING
           RETURNING id, workspace_id AS "workspaceId",
                     source_note_id AS source, target_note_id AS target,
                     created_at AS "createdAt"`,
          [workspaceId, source, target]
        )

        if (inserted.rows.length > 0) {
          return { link: inserted.rows[0], created: true }
        }

        const raced = await client.query(
          `SELECT id, workspace_id AS "workspaceId",
                  source_note_id AS source, target_note_id AS target,
                  created_at AS "createdAt"
           FROM public.note_links
           WHERE workspace_id = $1
             AND ((source_note_id = $2 AND target_note_id = $3)
               OR (source_note_id = $3 AND target_note_id = $2))
           LIMIT 1`,
          [workspaceId, sourceId, targetId]
        )

        return raced.rows.length > 0
          ? { link: raced.rows[0], created: false }
          : { invalid: true as const }
      })

      if ('invalid' in result) {
        return reply.code(400).send({
          error: 'Both notes must belong to this workspace'
        })
      }

      return reply.code(result.created ? 201 : 200).send({
        link: result.link,
        created: result.created
      })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.delete(
    '/api/workspaces/:workspaceId/links/:sourceId/:targetId',
    { onRequest: requireTrustedOrigin },
    async (request, reply) => {
      const params = z.object({
        workspaceId: z.string().uuid(),
        sourceId: z.string().uuid(),
        targetId: z.string().uuid()
      }).safeParse(request.params)

      if (!params.success) {
        return reply.code(400).send({ error: 'Invalid link IDs' })
      }

      try {
        const result = await withRequestSession(request, async (client) => {
          return client.query(
            `DELETE FROM public.note_links
             WHERE workspace_id = $1
               AND ((source_note_id = $2 AND target_note_id = $3)
                 OR (source_note_id = $3 AND target_note_id = $2))
             RETURNING id`,
            [
              params.data.workspaceId,
              params.data.sourceId,
              params.data.targetId
            ]
          )
        })

        return reply.send({ deleted: result.rows.length > 0 })
      } catch (error) {
        return handleAuthError(error, reply)
      }
    }
  )

}
