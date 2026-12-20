import 'dotenv/config'
import { constants } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { open, lstat, realpath, readdir } from 'node:fs/promises'
import path from 'node:path'
import { rm } from 'node:fs/promises'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createHash } from 'node:crypto'
import { fileTypeFromBuffer, fileTypeFromFile } from 'file-type'
import sharp from 'sharp'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { z } from 'zod'
import { validateQpdfJson } from './pdf-structure.js'
import { assertNoDuplicateJsonKeys } from './strict-json.js'

process.umask(0o007)

const MAX_OUTPUT_BYTES = 20 * 1024 * 1024

const envSchema = z.object({
  WORKER_INPUT_FILE: z.string().min(1),
  WORKER_DESCRIPTOR_FILE: z.string().min(1),
  WORKER_OUTPUT_DIR: z.string().min(1),
  WORKER_EXPECTED_JOB_ID: z.string().uuid()
})

const descriptorSchema = z.object({
  jobId: z.string().uuid(),
  kind: z.enum(['image', 'pdf']),
  expectedSize: z.number().int().positive().max(25 * 1024 * 1024),
  expectedSha256: z.string().regex(/^[a-f0-9]{64}$/)
}).strict()

async function readRegularFileNoFollow(
  filePath: string,
  maxBytes: number
): Promise<Buffer> {
  const handle = await open(
    filePath,
    constants.O_RDONLY | constants.O_NOFOLLOW
  )

  try {
    const info = await handle.stat()

    if (!info.isFile()) {
      throw new Error('Expected an opened regular file')
    }

    if (info.size < 1 || info.size > maxBytes) {
      throw new Error('File size exceeds permitted limits')
    }

    const data = await handle.readFile()

    if (data.length !== info.size || data.length > maxBytes) {
      throw new Error('File changed or exceeded its permitted size')
    }

    return data
  } finally {
    await handle.close()
  }
}

async function requireDirectory(dirPath: string): Promise<string> {
  const resolved = await realpath(dirPath)
  const info = await lstat(dirPath)

  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('Expected a directory, not a symlink')
  }

  if ((info.mode & 0o007) !== 0 || (info.mode & 0o002) !== 0) {
    throw new Error('Output directory must not be accessible to other users')
  }

  if ((info.mode & 0o020) === 0 || (info.mode & 0o2000) === 0) {
    throw new Error('Output directory must be group-writable and setgid')
  }

  if (info.gid !== 2000) {
    throw new Error('Output directory has an unexpected group')
  }

  const entries = await readdir(resolved)

  if (entries.length !== 0) {
    throw new Error('Output directory must be empty before processing')
  }

  return resolved
}

function inspectPdfStructure(inputPath: string): void {
  const result = spawnSync(
    '/usr/bin/qpdf',
    [
      '--json',
      '--json-key=qpdf',
      '--json-key=encrypt',
      '--json-stream-data=none',
      inputPath
    ],
    {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      timeout: 15_000,
      killSignal: 'SIGKILL',
      windowsHide: true,
      env: {
        PATH: '/usr/bin:/bin',
        LC_ALL: 'C'
      }
    }
  )

  if (result.error) {
    throw new Error('PDF structural inspection failed or exceeded its resource limit')
  }

  if (result.status !== 0 || result.signal !== null) {
    throw new Error('PDF structural inspection rejected the file')
  }

  let parsed: unknown

  try {
    assertNoDuplicateJsonKeys(result.stdout)
    parsed = JSON.parse(result.stdout)
  } catch {
    throw new Error('PDF structural inspection returned invalid or duplicate-key JSON')
  }

  validateQpdfJson(parsed)
}

async function main() {
  const env = envSchema.parse(process.env)

  const outputDir = await requireDirectory(env.WORKER_OUTPUT_DIR)

  const descriptorBuffer = await readRegularFileNoFollow(
    env.WORKER_DESCRIPTOR_FILE,
    4096
  )

  const descriptor = descriptorSchema.parse(
    JSON.parse(descriptorBuffer.toString('utf8'))
  )

  if (descriptor.jobId !== env.WORKER_EXPECTED_JOB_ID) {
    throw new Error('Job ID does not match the expected job')
  }

  const inputBuffer = await readRegularFileNoFollow(
    env.WORKER_INPUT_FILE,
    25 * 1024 * 1024
  )

  if (inputBuffer.length !== descriptor.expectedSize) {
    throw new Error('Input size does not match job descriptor')
  }

  const detected = await fileTypeFromBuffer(inputBuffer)

  const allowedTypes = descriptor.kind === 'image'
    ? ['image/png', 'image/jpeg', 'image/webp']
    : ['application/pdf']

  if (!detected || !allowedTypes.includes(detected.mime)) {
    throw new Error('Input file signature does not match an allowed format')
  }

  const hash = createHash('sha256')
  hash.update(inputBuffer)

  if (hash.digest('hex') !== descriptor.expectedSha256) {
    throw new Error('Input SHA-256 does not match job descriptor')
  }

  if (descriptor.kind === 'image') {
    const image = sharp(inputBuffer, {
      failOn: 'error',
      limitInputPixels: 40_000_000,
      sequentialRead: true
    })

    const metadata = await image.metadata()

    if (!metadata.width || !metadata.height ||
        metadata.width > 10_000 || metadata.height > 10_000 ||
        metadata.width * metadata.height > 40_000_000) {
      throw new Error('Image dimensions exceed permitted limits')
    }

    const outputFile = path.join(outputDir, 'normalized.webp')
    const outputPath = path.resolve(outputFile)

    if (!outputPath.startsWith(outputDir + path.sep)) {
      throw new Error('Invalid output path')
    }

    let outputSize = 0
    let outputCreated = false

    const sizeLimiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        outputSize += chunk.length

        if (outputSize > MAX_OUTPUT_BYTES) {
          callback(new Error('Processed image exceeds the 20 MiB output limit'))
          return
        }

        callback(null, chunk)
      }
    })

    try {
      const outputHandle = await open(
        outputPath,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o640
      )
      outputCreated = true

      await pipeline(
        image.rotate().webp({ quality: 85, effort: 4 }),
        sizeLimiter,
        outputHandle.createWriteStream({ autoClose: true })
      )

      const outputInfo = await lstat(outputPath)

      if (!outputInfo.isFile() || outputInfo.isSymbolicLink() ||
          outputInfo.size < 1 || outputInfo.size > MAX_OUTPUT_BYTES) {
        throw new Error('Processed image output violates size or file constraints')
      }

      const outputType = await fileTypeFromFile(outputPath)

      if (outputType?.mime !== 'image/webp') {
        throw new Error('Processed output is not a valid WebP image')
      }

      console.log(JSON.stringify({
        status: 'processed',
        jobId: descriptor.jobId,
        kind: descriptor.kind,
        outputFile: 'normalized.webp',
        outputSize: outputInfo.size,
        width: metadata.width,
        height: metadata.height
      }))
    } catch (error) {
      if (outputCreated) {
        await rm(outputPath, { force: true })
      }

      throw error
    }
    return
  }

  const MAX_PDF_PAGES = 500
  const MAX_PDF_OPERATORS = 500_000
  const PDF_TIMEOUT_MS = 30_000

  inspectPdfStructure(env.WORKER_INPUT_FILE)

  const task = pdfjs.getDocument({
    data: new Uint8Array(inputBuffer),
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
    stopAtErrors: true,
    useSystemFonts: false,
    maxImageSize: 16_000_000,
    standardFontDataUrl: '/app/node_modules/pdfjs-dist/standard_fonts/'
  })

  let timeout: ReturnType<typeof setTimeout> | undefined

  try {
    const validation = (async () => {
      const doc = await task.promise

      if (doc.numPages < 1 || doc.numPages > MAX_PDF_PAGES) {
        throw new Error('PDF page count exceeds permitted limits')
      }

      if (doc.isPureXfa) {
        throw new Error('XFA PDFs are not accepted')
      }

      const [javaScript, openAction, attachments] = await Promise.all([
        doc.getJSActions(),
        doc.getOpenAction(),
        doc.getAttachments()
      ])

      if (javaScript && javaScript.size > 0) {
        throw new Error('PDF JavaScript actions are not accepted')
      }

      if (openAction) {
        throw new Error('PDF automatic open actions are not accepted')
      }

      if (attachments && attachments.size > 0) {
        throw new Error('PDF embedded attachments are not accepted')
      }

      let totalOperators = 0

      for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
        const page = await doc.getPage(pageNumber)

        try {
          const operatorList = await page.getOperatorList()
          totalOperators += operatorList.fnArray.length
        } finally {
          page.cleanup()
        }

        if (totalOperators > MAX_PDF_OPERATORS) {
          throw new Error('PDF content complexity exceeds permitted limits')
        }
      }

      console.log(JSON.stringify({
        status: 'validated',
        jobId: descriptor.jobId,
        kind: descriptor.kind,
        pages: doc.numPages,
        operators: totalOperators,
        expectedSize: descriptor.expectedSize
      }))
    })()

    await Promise.race([
      validation,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('PDF processing exceeded the 30-second limit')),
          PDF_TIMEOUT_MS
        )
      })
    ])
  } finally {
    if (timeout) clearTimeout(timeout)
    await task.destroy()
  }
}

main().catch((error: unknown) => {
  console.error('Worker job rejected:', error instanceof Error ? error.message : 'Unknown error')
  process.exitCode = 1
})
