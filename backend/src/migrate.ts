import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'

const connectionString = process.env.MIGRATION_DATABASE_URL

if (!connectionString) {
  throw new Error('MIGRATION_DATABASE_URL must be configured')
}

const pool = new Pool({
  connectionString,
  max: 1,
  connectionTimeoutMillis: 5000
})

const db = drizzle(pool)

try {
  await migrate(db, { migrationsFolder: './drizzle' })
  console.log('Database migrations completed successfully.')
} catch (error) {
  console.error('Database migration failed:', error)
  process.exitCode = 1
} finally {
  await pool.end()
}
