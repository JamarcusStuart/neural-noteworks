import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { Pool } from 'pg'
import argon2 from 'argon2'
import { z } from 'zod'

const emailSchema = z.string().trim().email().max(254)

function hiddenPrompt(label: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
      reject(new Error('Password input requires an interactive terminal'))
      return
    }

    let value = ''
    stdout.write(label)
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')

    const cleanup = () => {
      stdin.removeListener('data', onData)
      stdin.setRawMode(false)
      stdin.pause()
      stdout.write('\n')
    }

    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === '\u0003') {
          cleanup()
          reject(new Error('Cancelled'))
          return
        }

        if (character === '\r' || character === '\n') {
          cleanup()
          resolve(value)
          return
        }

        if (character === '\u0004') {
          cleanup()
          reject(new Error('Input closed'))
          return
        }

        if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1)
          continue
        }

        if (character >= ' ' && character !== '\u007f') {
          value += character
        }
      }
    }

    stdin.on('data', onData)
  })
}

async function main(): Promise<void> {
  const connectionString = process.env.AUTH_DATABASE_URL

  if (!connectionString) {
    throw new Error('AUTH_DATABASE_URL must be configured')
  }

  const input = createInterface({ input: stdin, output: stdout })
  let email: string

  try {
    email = emailSchema.parse(
      await input.question('Account email: ')
    ).toLowerCase()
  } finally {
    input.close()
  }

  const password = await hiddenPrompt('Password (minimum 12 characters): ')

  if (password.length < 12 || password.length > 128) {
    throw new Error('Password must be between 12 and 128 characters')
  }

  const confirmation = await hiddenPrompt('Confirm password: ')

  if (password !== confirmation) {
    throw new Error('Passwords do not match')
  }

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
    hashLength: 32
  })

  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5000
  })

  try {
    const result = await pool.query<{ user_id: string }>(
      'SELECT auth.bootstrap_user($1, $2) AS user_id',
      [email, passwordHash]
    )

    console.log('Initial account created successfully.')
    console.log(`User ID: ${result.rows[0]?.user_id}`)
    console.log('Initial account is ready for administrator verification.')
  } finally {
    await pool.end()
    stdin.pause()
  }
}

main().catch((error: unknown) => {
  console.error(
    'Account bootstrap failed:',
    error instanceof Error ? error.message : 'Unknown error'
  )
  process.exitCode = 1
})
