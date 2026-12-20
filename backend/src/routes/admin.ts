import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { statfs, lstat } from 'node:fs/promises'
import argon2 from 'argon2'
import { z } from 'zod'
import { withRequestSession, requireTrustedOrigin, handleAuthError } from './security.js'

const password = z.string().min(12).max(128).refine(value => value.trim().length >= 12)
const mutation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), email: z.string().trim().email().max(254), password }).strict(),
  z.object({ action: z.literal('reset'), id: z.uuid(), password }).strict(),
  z.object({ action: z.enum(['promote', 'demote', 'disable', 'enable', 'revoke']), id: z.uuid() }).strict(),
])
const querySchema = z.object({ search: z.string().max(254).default(''), offset: z.coerce.number().int().min(0).max(1000000).default(0) })

async function adminGuard(client: PoolClient) {
  const result = await client.query<{ allowed: boolean }>('SELECT auth.admin_access() AS allowed')
  if (!result.rows[0]?.allowed) throw Object.assign(new Error('Administrator access required'), { code: '42501' })
}

function failure(error: unknown, reply: FastifyReply) {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
  if (code === '42501') return reply.code(403).send({ error: 'Administrator access required' })
  if (code === '23505') return reply.code(409).send({ error: 'An account with that email already exists' })
  if (code === 'P0002') return reply.code(404).send({ error: 'Account not found' })
  if (code === '22023') return reply.code(400).send({ error: 'Account operation not permitted' })
  if (code === '40P01' || code === '40001') return reply.code(409).send({ error: 'Concurrent change. Refresh and try again.' })
  // Don't log/return DB error detail, which can include values from a failed INSERT.
  if (error instanceof Error && error.name === 'UnauthorizedError') return handleAuthError(error, reply)
  return reply.code(500).send({ error: 'Administration request failed' })
}

async function guarded<T>(request: FastifyRequest, reply: FastifyReply, task: (client: PoolClient) => Promise<T>) {
  reply.header('Cache-Control', 'no-store')
  try {
    return await withRequestSession(request, async client => {
      await adminGuard(client)
      return task(client)
    })
  } catch (error) { return failure(error, reply) }
}

async function storageInfo() {
  const path = process.env.ATTACHMENT_STORAGE_DIR
  if (!path) return null
  try {
    const fs = await statfs(path)
    return { total: fs.blocks * fs.bsize, available: fs.bavail * fs.bsize, used: (fs.blocks - fs.bfree) * fs.bsize }
  } catch { return null }
}
async function brokerInfo() {
  const path = process.env.ATTACHMENT_BROKER_SOCKET
  if (!path) return 'Not configured'
  try { return (await lstat(path)).isSocket() ? 'Socket available' : 'Socket unavailable' }
  catch { return 'Socket unavailable' }
}

export async function registerAdminRoutes(app: FastifyInstance) {
  app.get('/api/admin/storage', async (request, reply) =>
    guarded(request, reply, async client =>
      (await client.query('SELECT auth.storage_report() AS report')).rows[0].report))
  app.post('/api/admin/storage', { onRequest: requireTrustedOrigin }, async (request, reply) =>
    guarded(request, reply, async client => {
      const input = z.object({
        id: z.string().uuid(),
        limit: z.number().int().min(0).max(1048576).nullable()
      }).strict().safeParse(request.body)
      if (!input.success) return reply.code(400).send({ error: 'Invalid account or storage limit' })
      await client.query('SELECT auth.set_storage_cap($1::uuid,$2::integer)', [input.data.id, input.data.limit])
      return (await client.query('SELECT auth.storage_report() AS report')).rows[0].report
    }))
  app.get('/api/admin/access', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    try {
      return await withRequestSession(request, async client => ({
        allowed: (await client.query<{ allowed: boolean }>('SELECT auth.admin_access() AS allowed')).rows[0]?.allowed === true
      }))
    } catch (error) { return failure(error, reply) }
  })
  app.get('/api/admin/accounts', async (request, reply) => {
    return guarded(request, reply, async client => {
      const parsed = querySchema.safeParse(request.query)
      if (!parsed.success) return reply.code(400).send({ error: 'Invalid account search' })
      const { search, offset } = parsed.data
      const result = await client.query('SELECT * FROM auth.admin_accounts($1,$2)', [search, offset])
      return { accounts: result.rows.slice(0, 100), more: result.rows.length > 100 }
    })
  })
  app.get('/api/admin/overview', async (request, reply) => {
    return guarded(request, reply, async client => {
      const result = await client.query('SELECT auth.admin_overview() AS overview')
      return { ...result.rows[0].overview, volume: await storageInfo(), broker: await brokerInfo(),
        storageConfigured: Boolean(process.env.ATTACHMENT_STORAGE_DIR), uptimeSeconds: Math.floor(process.uptime()) }
    })
  })
  app.get('/api/admin/audit', async (request, reply) => guarded(request, reply, async client => ({
    events: (await client.query('SELECT * FROM auth.admin_audit()')).rows
  })))
  app.post('/api/admin/accounts', { onRequest: requireTrustedOrigin, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    return guarded(request, reply, async client => {
      const parsed = mutation.safeParse(request.body)
      if (!parsed.success) return reply.code(400).send({ error: 'Invalid account request. Passwords require at least 12 characters.' })
      const data = parsed.data
      const hash = 'password' in data ? await argon2.hash(data.password, { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1, hashLength: 32 }) : null
      const result = await client.query('SELECT auth.admin_mutate($1,$2::uuid,$3,$4) AS id', [data.action, 'id' in data ? data.id : null, 'email' in data ? data.email : null, hash])
      return { id: result.rows[0].id }
    })
  })
}
