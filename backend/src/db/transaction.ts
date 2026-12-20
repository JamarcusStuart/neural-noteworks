import type { Pool, PoolClient } from 'pg'

export class UnauthorizedError extends Error {
  constructor() {
    super('Authentication required')
    this.name = 'UnauthorizedError'
  }
}

export async function withAuthenticatedTransaction<T>(
  pool: Pool,
  tokenHash: string,
  operation: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect()
  let transactionStarted = false
  let connectionError: Error | undefined

  try {
    await client.query('BEGIN')
    transactionStarted = true

    const result = await client.query<{ authenticated: boolean }>(
      'SELECT auth.authenticate_session($1) AS authenticated',
      [tokenHash]
    )

    if (result.rows[0]?.authenticated !== true) {
      throw new UnauthorizedError()
    }

    const value = await operation(client)

    await client.query('COMMIT')
    transactionStarted = false

    return value
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK')
      } catch (rollbackError) {
        connectionError = rollbackError instanceof Error
          ? rollbackError
          : new Error('Transaction rollback failed')
      }
    }

    throw error
  } finally {
    client.release(connectionError)
  }
}
