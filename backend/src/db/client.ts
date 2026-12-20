import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from './schema.js'

const connectionString = process.env.DATABASE_URL
const authConnectionString = process.env.AUTH_DATABASE_URL

if (!connectionString) {
  throw new Error('DATABASE_URL must be configured')
}

if (!authConnectionString) {
  throw new Error('AUTH_DATABASE_URL must be configured')
}

const poolSize = Number(process.env.DB_POOL_SIZE ?? 10)

if (!Number.isInteger(poolSize) || poolSize < 1 || poolSize > 50) {
  throw new Error('DB_POOL_SIZE must be an integer between 1 and 50')
}

export const pool = new Pool({
  connectionString,
  max: poolSize,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  allowExitOnIdle: false
})

export const authPool = new Pool({
  connectionString: authConnectionString,
  max: 3,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  allowExitOnIdle: false
})

pool.on('error', (error) => {
  console.error('Unexpected runtime database pool error:', error)
})

authPool.on('error', (error) => {
  console.error('Unexpected authentication database pool error:', error)
})

export const db = drizzle(pool, { schema })

export async function closeDatabase(): Promise<void> {
  await Promise.all([
    pool.end(),
    authPool.end()
  ])
}
