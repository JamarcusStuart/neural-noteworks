import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { pool } from '../db/client.js'
import { UnauthorizedError, withAuthenticatedTransaction } from '../db/transaction.js'

const defaults = {
  theme: 'Midnight',
  accent: 'Cyan',
  density: 'Comfortable',
  fontSize: 'Default'
} as const

const preferencesSchema = z.object({
  sidebar: z.enum(['Auto', 'Narrow', 'Wide']).optional(),
  guides: z.enum(['Subtle', 'Strong', 'Off']).optional(),
  contrast: z.enum(['Standard', 'Higher']).optional(),
  measure: z.enum(['Standard', 'Focused', 'Wide']).optional(),
  readingSize: z.enum(['15 px', '17 px', '19 px']).optional(),
  labelSize: z.enum(['12 px', '14 px', '16 px']).optional(),
  size: z.enum(["Standard", "Small", "Large"]).optional(),
  labels: z.enum(["Auto", "Always", "Selected"]).optional(),
  particles: z.enum(["On", "Off"]).optional(),
  font: z.enum(["Inherit", "Georgia", "Arial", "Monospace"]).optional(),
  spacing: z.enum(["1.75", "1.5", "2"]).optional(),
  spell: z.enum(["On", "Off"]).optional(),
  week: z.enum(["Sunday", "Monday"]).optional(),
  clock: z.enum(["12 hour", "24 hour"]).optional(),
  duration: z.enum(["60 min", "15 min", "30 min", "90 min"]).optional(),
  view: z.enum(["Week", "Day", "Month"]).optional(),
  startup: z.enum(["Graph", "All Notes", "Calendar"]).optional(),
  motion: z.enum(["System", "Reduced"]).optional(),
  theme: z.enum(['Midnight', 'Slate', 'Deep Navy', 'Light', 'Pine', 'Dusk', 'Espresso', 'Paper', 'System']),
  accent: z.enum(['Cyan', 'Purple', 'Blue', 'Green', 'Orange', 'Pink', 'Gold', 'Coral']),
  density: z.enum(['Compact', 'Comfortable', 'Spacious']),
  fontSize: z.enum(['Small', 'Default', 'Large'])
}).strict()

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

export async function registerPreferencesRoutes(
  app: FastifyInstance
): Promise<void> {
  app.get('/api/preferences', async (request, reply) => {
    try {
      const result = await withRequestSession(request, async (client) => {
        return client.query(
          `SELECT preferences || ui_options AS preferences
           FROM public.user_preferences
           WHERE user_id = auth.current_app_user_id()`
        )
      })

      const hasPreferences = result.rows.length > 0
      const preferences = hasPreferences
        ? preferencesSchema.safeParse(result.rows[0].preferences)
        : null

      if (hasPreferences && !preferences?.success) {
        request.log.error('Stored user preferences have an invalid format')
        return reply.code(500).send({ error: 'Stored preferences are invalid' })
      }

      reply.header('Cache-Control','no-store')
      return reply.send({
        preferences: preferences?.success ? preferences.data : defaults,
        hasPreferences
      })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })

  app.put('/api/preferences', { onRequest: requireTrustedOrigin }, async (request, reply) => {
    const parsed = preferencesSchema.safeParse(request.body)

    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid preferences' })
    }

    const {theme,accent,density,fontSize,...options} = parsed.data
    try {
      const result = await withRequestSession(request, async (client) => {
        return client.query(
          `INSERT INTO public.user_preferences
             (user_id, preferences, ui_options, updated_at)
           VALUES (auth.current_app_user_id(), $1::jsonb, $2::jsonb, now())
           ON CONFLICT (user_id)
           DO UPDATE SET
             preferences = EXCLUDED.preferences,
             ui_options = public.user_preferences.ui_options || EXCLUDED.ui_options,
             updated_at = now()
           RETURNING preferences || ui_options AS preferences, updated_at AS "updatedAt"`,
          [JSON.stringify({theme,accent,density,fontSize}), JSON.stringify(options)]
        )
      })

      return reply.send({
        preferences: result.rows[0].preferences,
        updatedAt: result.rows[0].updatedAt
      })
    } catch (error) {
      return handleAuthError(error, reply)
    }
  })
}
