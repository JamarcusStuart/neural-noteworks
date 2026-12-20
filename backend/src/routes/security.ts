import type { FastifyReply, FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { createHash } from 'node:crypto'
import { pool } from '../db/client.js'
import { UnauthorizedError, withAuthenticatedTransaction } from '../db/transaction.js'

const appOrigin = process.env.APP_ORIGIN

if (!appOrigin || new URL(appOrigin).origin !== appOrigin) {
  throw new Error('APP_ORIGIN must be a valid origin')
}

export async function requireTrustedOrigin(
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

export function withRequestSession<T>(
  request: FastifyRequest,
  operation: (client: PoolClient) => Promise<T>
): Promise<T> {
  const token = request.cookies.neural_session

  if (!token || !/^[0-9a-f]{64}$/.test(token)) {
    throw new UnauthorizedError()
  }

  return withAuthenticatedTransaction(pool, hashToken(token), operation)
}

export function handleAuthError(error: unknown, reply: FastifyReply) {
  if (error instanceof UnauthorizedError) {
    return reply.code(401).send({ error: 'Authentication required' })
  }

  throw error
}
