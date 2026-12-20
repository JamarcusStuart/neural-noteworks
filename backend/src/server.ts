import {schedule} from './routes/schedule.js'
import {registerPhoto} from './routes/photo.js'
import 'dotenv/config'
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import multipart from '@fastify/multipart'
import { z } from 'zod'
import { closeDatabase, pool } from './db/client.js'
import { createAttachmentStorage } from './attachments/storage.js'
import {personal} from './routes/personal.js'
import { registerAdminRoutes } from './routes/admin.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerWorkspaceRoutes } from './routes/workspaces.js'
import { registerPreferencesRoutes } from './routes/preferences.js'
import { organizer } from './routes/organizer.js'
import { sparks } from './routes/sparks.js'
import { atlas } from './routes/atlas.js'
import { registerContentRoutes, registerNoteRoutes } from './routes/content.js'
import { registerAttachmentRoutes } from './routes/attachments.js'

const envSchema = z.object({
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  TRUST_PROXY: z.string().default(''),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_WINDOW: z.string().default('1 minute'),
  ATTACHMENT_STORAGE_DIR: z.string().startsWith('/').optional(),
  ATTACHMENT_BROKER_SOCKET: z.string().startsWith('/').refine((value) => value.indexOf(String.fromCharCode(0)) == -1).optional(),
})

const env = envSchema.parse(process.env)

const trustProxy = env.TRUST_PROXY
  ? env.TRUST_PROXY.split(',').map((entry) => entry.trim()).filter(Boolean)
  : false

const app = Fastify({
  logger: true,
  trustProxy
})

const attachmentStorage = env.ATTACHMENT_STORAGE_DIR
  ? createAttachmentStorage(env.ATTACHMENT_STORAGE_DIR)
  : null

if (attachmentStorage) {
  try {
    await attachmentStorage.initialize()
    app.log.info('Attachment storage initialized')
  } catch (error) {
    app.log.error({ err: error }, 'Attachment storage initialization failed')
    await closeDatabase()
    process.exit(1)
  }
}

await app.register(helmet, {
  global: true,
  contentSecurityPolicy: false
})

await app.register(cookie)

await app.register(rateLimit, {
  global: true,
  max: env.RATE_LIMIT_MAX,
  timeWindow: env.RATE_LIMIT_WINDOW
})

await app.register(multipart, {
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 1,
    fields: 0,
    parts: 1
  }
})

app.setErrorHandler((error, request, reply) => {
  request.log.error(error)

  const isRlsViolation =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '42501' &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.includes('violates row-level security policy')

  const isInvalidFolderReference =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23503' &&
    'constraint' in error &&
    error.constraint === 'notes_folder_same_workspace_fk'

  const statusCode = isRlsViolation
    ? 403
    : isInvalidFolderReference
      ? 400
      : typeof error === 'object' &&
        error !== null &&
        'statusCode' in error &&
        typeof error.statusCode === 'number' &&
        error.statusCode >= 400 &&
        error.statusCode < 500
      ? error.statusCode
      : 500

  const message = isRlsViolation
    ? 'Access denied'
    : isInvalidFolderReference
      ? 'Invalid folder reference'
      : statusCode !== 500 &&
        typeof error === 'object' &&
        error !== null &&
        'message' in error &&
        typeof error.message === 'string'
      ? error.message
      : 'Internal server error'

  return reply.code(statusCode).send({ error: message })
})

await app.register(registerAuthRoutes)
await app.register(registerAdminRoutes)
await app.register(personal)
registerPhoto(app,attachmentStorage,env.ATTACHMENT_BROKER_SOCKET ?? null)
await app.register(registerWorkspaceRoutes)
await app.register(registerPreferencesRoutes)
await app.register(schedule)
await app.register(registerContentRoutes)
await app.register(organizer)
await app.register(sparks)
await app.register(atlas)
await app.register(registerNoteRoutes)
await app.register(registerAttachmentRoutes, {
  storage: attachmentStorage,
  brokerSocketPath: env.ATTACHMENT_BROKER_SOCKET ?? null
})

app.get('/api/health', async (_request, reply) => {
  try {
    await pool.query('SELECT 1')
    return { status: 'ok', database: 'connected' }
  } catch {
    return reply.code(503).send({
      status: 'unavailable',
      database: 'disconnected'
    })
  }
})

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'Shutting down API')
  try {
    await app.close()
    await closeDatabase()
    process.exit(0)
  } catch (error) {
    app.log.error(error)
    process.exit(1)
  }
}

process.once('SIGTERM', () => void shutdown('SIGTERM'))
process.once('SIGINT', () => void shutdown('SIGINT'))

try {
  await app.listen({
    host: env.HOST,
    port: env.PORT
  })
} catch (error) {
  app.log.error(error)
  await closeDatabase()
  process.exit(1)
}
