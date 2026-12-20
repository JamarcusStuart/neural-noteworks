import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { pool } from '../db/client.js'
import { UnauthorizedError, withAuthenticatedTransaction } from '../db/transaction.js'

const paramsSchema = z.object({
  id: z.string().uuid()
})

const createSchema = z.object({
  name: z.string().trim().min(1).max(120)
}).strict()

const updateSchema = createSchema

const appOrigin = process.env.APP_ORIGIN

if (!appOrigin || new URL(appOrigin).origin !== appOrigin) {
  throw new Error('APP_ORIGIN must be a valid origin')
}

async function requireTrustedOrigin(
  request: FastifyRequest,
  reply: FastifyReply
) {
  if (request.headers.origin !== appOrigin) {
    return reply.code(403).send({ error: 'Invalid request origin' })
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function withRequestSession<T>(
  request: FastifyRequest,
  operation: (client: PoolClient) => Promise<T>
): Promise<T> {
  const token = request.cookies.neural_session

  if (!token || !/^[0-9a-f]{64}$/.test(token)) {
    throw new UnauthorizedError()
  }

  return withAuthenticatedTransaction(pool, hashToken(token), operation)
}

function handleAuthError(error: unknown, reply: FastifyReply) {
  if (error instanceof UnauthorizedError) {
    return reply.code(401).send({ error: 'Authentication required' })
  }

  throw error
}

export async function registerWorkspaceRoutes(
  app: FastifyInstance
): Promise<void> {
  app.get('/api/workspaces', async (request, reply) => {
    try {
      const rows = await withRequestSession(request, async (client) => {
        const result = await client.query(
          `SELECT id, name, created_at AS "createdAt",
                  updated_at AS "updatedAt"
           FROM public.workspaces
           ORDER BY created_at ASC`
        )
        return result.rows
      })

      return reply.send({ workspaces: rows })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.post('/api/workspaces', { onRequest: requireTrustedOrigin }, async (request, reply) => {
    const parsed = createSchema.safeParse(request.body)

    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid workspace name' })
    }

    try {
      const result = await withRequestSession(request, async (client) => {
        return client.query(
          `INSERT INTO public.workspaces (owner_id, name)
           VALUES (auth.current_app_user_id(), $1)
           RETURNING id, name, created_at AS "createdAt",
                     updated_at AS "updatedAt"`,
          [parsed.data.name]
        )
      })

      return reply.code(201).send({ workspace: result.rows[0] })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.patch('/api/workspaces/:id', { onRequest: requireTrustedOrigin }, async (request, reply) => {
    const params = paramsSchema.safeParse(request.params)
    const body = updateSchema.safeParse(request.body)

    if (!params.success || !body.success) {
      return reply.code(400).send({ error: 'Invalid workspace update' })
    }

    try {
      const result = await withRequestSession(request, async (client) => {
        return client.query(
          `UPDATE public.workspaces
           SET name = $1, updated_at = now()
           WHERE id = $2
           RETURNING id, name, created_at AS "createdAt",
                     updated_at AS "updatedAt"`,
          [body.data.name, params.data.id]
        )
      })

      if (result.rows.length === 0) {
        return reply.code(404).send({ error: 'Workspace not found' })
      }

      return reply.send({ workspace: result.rows[0] })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.delete('/api/workspaces/:id', { onRequest: requireTrustedOrigin }, async (request, reply) => {
    const params = paramsSchema.safeParse(request.params)

    if (!params.success) {
      return reply.code(400).send({ error: 'Invalid workspace ID' })
    }

    try {
      const result = await withRequestSession(request, async (client) => {
        return client.query(
          `DELETE FROM public.workspaces
           WHERE id = $1
           RETURNING id`,
          [params.data.id]
        )
      })

      if (result.rows.length === 0) {
        return reply.code(404).send({ error: 'Workspace not found' })
      }

      return reply.send({ deleted: true })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })
}
