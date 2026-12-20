import 'dotenv/config'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { Pool, type QueryResultRow } from 'pg'
import { z } from 'zod'
import { createAttachmentStorage } from './attachments/storage.js'

const envSchema = z.object({
  ATTACHMENT_CLEANUP_DB_HOST: z.string().min(1),
  ATTACHMENT_CLEANUP_DB_PORT: z.coerce.number().int().min(1).max(65535),
  ATTACHMENT_CLEANUP_DB_NAME: z.string().min(1),
  ATTACHMENT_CLEANUP_DB_USER: z.string().min(1),
  DATABASE_CLEANUP_PASSWORD: z.string().min(1),
  ATTACHMENT_STORAGE_DIR: z.string().startsWith('/'),
  ATTACHMENT_CLEANUP_BATCH_SIZE: z.coerce.number()
    .int()
    .min(1)
    .max(10)
    .default(5)
})

const jobSchema = z.object({
  id: z.string().uuid(),
  storage_key: z.string().regex(/^[a-f0-9]{64}$/),
  lease_token: z.string().uuid(),
  attempts: z.number().int().min(1).max(12),
  lease_expires_at: z.date()
}).strict()

type CleanupJob = z.infer<typeof jobSchema>

interface CleanupJobRow extends QueryResultRow {
  id: unknown
  storage_key: unknown
  lease_token: unknown
  attempts: unknown
  lease_expires_at: unknown
}

async function processBatch(
  pool: Pool,
  batchSize: number,
  storage: ReturnType<typeof createAttachmentStorage>
): Promise<{ claimed: number; completed: number; problems: number }> {
  const result = await pool.query<CleanupJobRow>(
    'SELECT * FROM public.claim_attachment_cleanup_jobs($1)',
    [batchSize]
  )

  let completed = 0
  let problems = 0

  for (const rawJob of result.rows) {
    const parsed = jobSchema.safeParse(rawJob)

    if (!parsed.success) {
      problems += 1
      console.error(
        'A claimed cleanup job had invalid data; its lease was left to expire.'
      )
      continue
    }

    const job: CleanupJob = parsed.data

    try {
      await storage.removeObject(job.storage_key)
    } catch {
      problems += 1

      try {
        const retry = await pool.query<{ retried: boolean }>(
          `SELECT public.retry_attachment_cleanup_job(
            $1::uuid, $2::uuid, $3::text
          ) AS retried`,
          [job.id, job.lease_token, 'storage_error']
        )

        if (retry.rows[0]?.retried !== true) {
          console.error(
            'Storage cleanup failed; the job could not be rescheduled with its current lease.'
          )
        } else {
          console.error(
            'Storage cleanup failed; the job was rescheduled.'
          )
        }
      } catch {
        console.error(
          'Storage cleanup failed and retry recording failed; the lease will expire.'
        )
      }

      continue
    }

    try {
      const completion = await pool.query<{ completed: boolean }>(
        `SELECT public.complete_attachment_cleanup_job(
          $1::uuid, $2::uuid
        ) AS completed`,
        [job.id, job.lease_token]
      )

      if (completion.rows[0]?.completed === true) {
        completed += 1
      } else {
        problems += 1
        console.error(
          'The object was removed, but its cleanup lease could not be completed.'
        )
      }
    } catch {
      problems += 1
      console.error(
        'The object was removed, but completion could not be recorded; a later run can safely retry.'
      )
    }
  }

  return {
    claimed: result.rows.length,
    completed,
    problems
  }
}

async function main(): Promise<void> {
  const env = envSchema.parse(process.env)

  const pool = new Pool({
    host: env.ATTACHMENT_CLEANUP_DB_HOST,
    port: env.ATTACHMENT_CLEANUP_DB_PORT,
    database: env.ATTACHMENT_CLEANUP_DB_NAME,
    user: env.ATTACHMENT_CLEANUP_DB_USER,
    password: env.DATABASE_CLEANUP_PASSWORD,
    max: 1,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    allowExitOnIdle: false
  })

  pool.on('error', () => {
    console.error('Unexpected cleanup database connection error.')
  })

  try {
    const storage = createAttachmentStorage(env.ATTACHMENT_STORAGE_DIR)
    await storage.initialize()

    const result = await processBatch(
      pool,
      env.ATTACHMENT_CLEANUP_BATCH_SIZE,
      storage
    )

    console.info(
      `Attachment cleanup batch finished: ${result.claimed} claimed, ` +
      `${result.completed} completed, ${result.problems} problems.`
    )

    if (result.problems > 0) {
      process.exitCode = 1
    }
  } finally {
    await pool.end()
  }
}

const invokedDirectly = process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url

if (invokedDirectly) {
  main().catch(() => {
    console.error('Attachment cleanup runner failed.')
    process.exitCode = 1
  })
}
