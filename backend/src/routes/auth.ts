import type { FastifyInstance } from 'fastify'
import argon2 from 'argon2'
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { authPool, pool } from '../db/client.js'
import { UnauthorizedError, withAuthenticatedTransaction } from '../db/transaction.js'

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128)
}).strict()

const passwordHashOptions = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
  hashLength: 32
}

const appOrigin = process.env.APP_ORIGIN

if (!appOrigin) {
  throw new Error('APP_ORIGIN must be configured')
}

let normalizedAppOrigin: string

try {
  const parsedOrigin = new URL(appOrigin)

  if (
    parsedOrigin.origin !== appOrigin ||
    (process.env.NODE_ENV === 'production' && parsedOrigin.protocol !== 'https:')
  ) {
    throw new Error()
  }

  normalizedAppOrigin = parsedOrigin.origin
} catch {
  throw new Error('APP_ORIGIN must be a valid origin without a path')
}

function hasTrustedOrigin(origin: string | undefined): boolean {
  return origin === normalizedAppOrigin
}

const sessionCookieName = 'neural_session'
const sessionTtlHours = Number(process.env.SESSION_TTL_HOURS ?? 168)

if (
  !Number.isInteger(sessionTtlHours) ||
  sessionTtlHours < 1 ||
  sessionTtlHours > 168
) {
  throw new Error('SESSION_TTL_HOURS must be between 1 and 168')
}

const sessionTtlSeconds = sessionTtlHours * 60 * 60

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  const dummyHash = await argon2.hash(
    randomBytes(32).toString('hex'),
    passwordHashOptions
  )

  const cookieSecure =
    process.env.NODE_ENV === 'production' ||
    process.env.COOKIE_SECURE === 'true'

  app.post('/api/auth/login', {
    onRequest: async (request, reply) => {
      if (!hasTrustedOrigin(request.headers.origin)) {
        return reply.code(403).send({ error: 'Invalid request origin' })
      }
    },
    config: {
      rateLimit: {
        max: 5,
        timeWindow: '15 minutes'
      }
    }
  }, async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body)

    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid login request' })
    }

    const email = normalizeEmail(parsed.data.email)

    const result = await authPool.query<{
      user_id: string
      password_hash: string
      disabled: boolean
    }>(
      'SELECT user_id, password_hash, disabled FROM auth.user_by_email($1)',
      [email]
    )

    const account = result.rows[0]

    let passwordValid = false

    try {
      passwordValid = await argon2.verify(
        account?.password_hash ?? dummyHash,
        parsed.data.password
      )
    } catch {
      passwordValid = false
    }

    if (!account || account.disabled || !passwordValid) {
      return reply.code(401).send({
        error: 'Invalid email or password'
      })
    }

    const token = randomBytes(32).toString('hex')
    const tokenHash = hashToken(token)
    const expiresAt = new Date(Date.now() + sessionTtlSeconds * 1000)

    const session = await authPool.query<{ id: string | null }>(
      'SELECT auth.create_verified_session($1::uuid, $2, $3, $4::timestamptz) AS id',
      [account.user_id, account.password_hash, tokenHash, expiresAt.toISOString()]
    )
    if (!session.rows[0]?.id) return reply.code(401).send({ error: 'Invalid email or password' })

    reply.setCookie(sessionCookieName, token, {
      path: '/',
      httpOnly: true,
      secure: cookieSecure,
      sameSite: 'lax',
      maxAge: sessionTtlSeconds,
      expires: expiresAt
    })

    return reply.send({
      authenticated: true
    })
  })

  app.get('/api/auth/me', async (request, reply) => {
    const token = request.cookies[sessionCookieName]

    if (!token || !/^[0-9a-f]{64}$/.test(token)) {
      reply.clearCookie(sessionCookieName, {
        path: '/',
        httpOnly: true,
        secure: cookieSecure,
        sameSite: 'lax'
      })
      return reply.code(401).send({ error: 'Authentication required' })
    }

    try {
      const userId = await withAuthenticatedTransaction(
        pool,
        hashToken(token),
        async (client) => {
          const result = await client.query<{ user_id: string | null }>(
            'SELECT auth.current_app_user_id() AS user_id'
          )

          return result.rows[0]?.user_id ?? null
        }
      )

      if (!userId) {
        reply.clearCookie(sessionCookieName, {
          path: '/',
          httpOnly: true,
          secure: cookieSecure,
          sameSite: 'lax'
        })
        return reply.code(401).send({ error: 'Authentication required' })
      }

      return reply.send({
        authenticated: true,
        userId
      })
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        reply.clearCookie(sessionCookieName, {
          path: '/',
          httpOnly: true,
          secure: cookieSecure,
          sameSite: 'lax'
        })
        return reply.code(401).send({ error: 'Authentication required' })
      }

      throw error
    }
  })

  app.post('/api/auth/logout', {
    onRequest: async (request, reply) => {
      if (!hasTrustedOrigin(request.headers.origin)) {
        return reply.code(403).send({ error: 'Invalid request origin' })
      }
    }
  }, async (request, reply) => {
    const token = request.cookies[sessionCookieName]

    if (token && /^[0-9a-f]{64}$/.test(token)) {
      await authPool.query(
        'SELECT auth.revoke_session($1)',
        [hashToken(token)]
      )
    }

    reply.clearCookie(sessionCookieName, {
      path: '/',
      httpOnly: true,
      secure: cookieSecure,
      sameSite: 'lax'
    })

    return reply.send({ authenticated: false })
  })
}
