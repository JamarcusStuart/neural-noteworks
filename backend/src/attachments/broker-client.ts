import { open } from 'node:fs/promises'
import { constants as fsConstants, createReadStream } from 'node:fs'
import { request } from 'node:http'
import { assertNoDuplicateJsonKeys } from '../strict-json.js'

const MAX_INPUT_BYTES = 25 * 1024 * 1024
const MAX_IMAGE_OUTPUT_BYTES = 20 * 1024 * 1024
const MAX_ERROR_BYTES = 64 * 1024
const REQUEST_TIMEOUT_MS = 55_000

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export class BrokerError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number
  ) {
    super(message)
    this.name = 'BrokerError'
  }
}

export interface ProcessedImage {
  jobId: string
  mediaType: 'image/webp'
  sizeBytes: number
  width: number
  height: number
  data: Buffer
}

export interface ValidatedPdf {
  jobId: string
  status: 'validated'
  pages: number
  operators: number
  expectedSize: number
}

interface BrokerResponse {
  statusCode: number
  contentType: string
  headers: Record<string, string | string[] | undefined>
  body: Buffer
}

function getSingleHeader(
  headers: BrokerResponse['headers'],
  name: string
): string | undefined {
  const value = headers[name.toLowerCase()]
  return typeof value === 'string' ? value : undefined
}

function parsePositiveIntegerHeader(
  headers: BrokerResponse['headers'],
  name: string
): number {
  const value = getSingleHeader(headers, name)

  if (!value || !/^[1-9][0-9]*$/.test(value)) {
    throw new BrokerError(`Broker returned an invalid ${name} header`)
  }

  const parsed = Number(value)

  if (!Number.isSafeInteger(parsed)) {
    throw new BrokerError(`Broker returned an invalid ${name} header`)
  }

  return parsed
}

async function sendFile(
  socketPath: string,
  endpoint: '/v1/jobs/image' | '/v1/jobs/pdf' | '/v1/jobs/video',
  filePath: string,
  expectedSize: number,
  maxResponseBytes: number
): Promise<BrokerResponse> {
  if (!socketPath || !socketPath.startsWith('/')) {
    throw new BrokerError('Broker socket path is not configured')
  }

  if (
    !Number.isSafeInteger(expectedSize) ||
    expectedSize < 1 ||
    expectedSize > MAX_INPUT_BYTES
  ) {
    throw new BrokerError('Input file size is outside the permitted range')
  }

  let file

  try {
    file = await open(filePath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW)
  } catch {
    throw new BrokerError('Could not safely open the input file')
  }

  try {
    const info = await file.stat()

    if (!info.isFile() || info.size !== expectedSize) {
      throw new BrokerError('Input file changed or is not a regular file')
    }

    const source = createReadStream(filePath, {
      fd: file.fd,
      autoClose: false
    })

    return await new Promise<BrokerResponse>((resolve, reject) => {
      let settled = false
      let responseBytes = 0
      let bytesRead = 0
      let sourceEnded = false
      let requestFinished = false
      let responseEnded = false
      let responseStream: import('node:http').IncomingMessage | undefined
      let req: ReturnType<typeof request> | undefined
      let responseResult: BrokerResponse | undefined
      const chunks: Buffer[] = []

      const finish = (
        error?: Error,
        result?: BrokerResponse
      ) => {
        if (settled) return
        settled = true
        clearTimeout(deadline)

        if (error) {
          source.destroy()
          responseStream?.destroy()
          req?.destroy()
          reject(error)
        } else if (result) {
          resolve(result)
        } else {
          source.destroy()
          responseStream?.destroy()
          req?.destroy()
          reject(new BrokerError('Broker request failed'))
        }
      }

      const maybeFinish = () => {
        if (
          sourceEnded &&
          requestFinished &&
          responseEnded &&
          responseResult
        ) {
          finish(undefined, responseResult)
        }
      }

      const deadline = setTimeout(() => {
        req?.destroy(new Error('Broker request deadline exceeded'))
      }, REQUEST_TIMEOUT_MS)

      req = request({
        socketPath,
        path: endpoint,
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(expectedSize),
          'Connection': 'close'
        }
      }, (res) => {
        responseStream = res

        if (!req?.writableFinished) {
          finish(new BrokerError("Broker responded before the full input was sent"))
          return
        }

        const statusCode = res.statusCode ?? 0
        const contentType = String(res.headers['content-type'] ?? '')
          .split(';', 1)[0]
          ?.trim()
          .toLowerCase() ?? ''

        res.on('data', (chunk: Buffer | string) => {
          const buffer = Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(chunk)

          responseBytes += buffer.length

          if (responseBytes > maxResponseBytes) {
            finish(new BrokerError('Broker response exceeded its size limit'))
            return
          }

          chunks.push(buffer)
        })

        res.on('aborted', () => {
          finish(new BrokerError('Broker response was interrupted'))
        })

        res.on('error', () => {
          finish(new BrokerError('Could not read broker response'))
        })

        res.on('close', () => {
          if (!res.complete) {
            finish(new BrokerError('Broker response was incomplete'))
          }
        })

        res.on('end', () => {
          if (!res.complete) {
            finish(new BrokerError('Broker response was incomplete'))
            return
          }

          if (statusCode !== 200) {
            finish(new BrokerError(
              `Broker rejected the file (HTTP ${statusCode})`,
              statusCode
            ))
            return
          }

          responseEnded = true
          responseResult = {
            statusCode,
            contentType,
            headers: res.headers,
            body: Buffer.concat(chunks)
          }
          maybeFinish()
        })
      })

      req.on('finish', () => {
        requestFinished = true
        maybeFinish()
      })

      req.on('error', () => {
        if (responseStream && !responseStream.complete) {
          finish(new BrokerError('Broker response was interrupted'))
          return
        }

        finish(new BrokerError('Broker request failed or timed out'))
      })

      source.on('data', (chunk: Buffer | string) => {
        bytesRead += Buffer.isBuffer(chunk)
          ? chunk.length
          : Buffer.byteLength(chunk)

        if (bytesRead > expectedSize) {
          finish(new BrokerError('Input file changed while being streamed'))
        }
      })

      source.on('end', () => {
        if (bytesRead !== expectedSize) {
          finish(new BrokerError('Input file changed while being streamed'))
          return
        }

        sourceEnded = true
        maybeFinish()
      })

      source.on('error', () => {
        finish(new BrokerError('Could not stream input file'))
      })

      source.pipe(req)
    })
  } finally {
    await file.close().catch(() => undefined)
  }
}

export async function processImageFile(
  socketPath: string,
  filePath: string,
  expectedSize: number
): Promise<ProcessedImage> {
  const response = await sendFile(
    socketPath,
    '/v1/jobs/image',
    filePath,
    expectedSize,
    MAX_IMAGE_OUTPUT_BYTES
  )

  if (response.contentType !== 'image/webp') {
    throw new BrokerError('Broker returned an unexpected image content type')
  }

  const jobId = getSingleHeader(response.headers, 'x-worker-job-id')

  if (!jobId || !UUID_PATTERN.test(jobId)) {
    throw new BrokerError('Broker returned an invalid job identifier')
  }

  const width = parsePositiveIntegerHeader(
    response.headers,
    'x-image-width'
  )
  const height = parsePositiveIntegerHeader(
    response.headers,
    'x-image-height'
  )

  if (
    width > 10_000 ||
    height > 10_000 ||
    width * height > 40_000_000
  ) {
    throw new BrokerError('Broker returned invalid image dimensions')
  }

  const data = response.body

  if (
    data.length < 12 ||
    data.length > MAX_IMAGE_OUTPUT_BYTES ||
    data.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    data.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    throw new BrokerError('Broker returned invalid WebP data')
  }

  const declaredLength = getSingleHeader(
    response.headers,
    'content-length'
  )

  if (
    declaredLength !== undefined &&
    (!/^[0-9]+$/.test(declaredLength) ||
      Number(declaredLength) !== data.length)
  ) {
    throw new BrokerError('Broker image response length did not match')
  }

  return {
    jobId,
    mediaType: 'image/webp',
    sizeBytes: data.length,
    width,
    height,
    data
  }
}

export async function validatePdfFile(
  socketPath: string,
  filePath: string,
  expectedSize: number
): Promise<ValidatedPdf> {
  const response = await sendFile(
    socketPath,
    '/v1/jobs/pdf',
    filePath,
    expectedSize,
    MAX_ERROR_BYTES
  )

  if (response.contentType !== 'application/json') {
    throw new BrokerError('Broker returned an unexpected PDF content type')
  }

  const jobId = getSingleHeader(response.headers, 'x-worker-job-id')

  if (!jobId || !UUID_PATTERN.test(jobId)) {
    throw new BrokerError('Broker returned an invalid job identifier')
  }

  let value: unknown

  try {
    const text = response.body.toString('utf8')
    assertNoDuplicateJsonKeys(text)
    value = JSON.parse(text)
  } catch {
    throw new BrokerError('Broker returned malformed PDF validation data')
  }

  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new BrokerError('Broker returned an invalid PDF result')
  }

  const result = value as Record<string, unknown>
  const allowedKeys = new Set([
    'status',
    'jobId',
    'kind',
    'pages',
    'operators',
    'expectedSize'
  ])

  if (
    Object.keys(result).some((key) => !allowedKeys.has(key)) ||
    result.status !== 'validated' ||
    result.jobId !== jobId ||
    result.kind !== 'pdf' ||
    !Number.isSafeInteger(result.pages) ||
    (result.pages as number) < 1 ||
    (result.pages as number) > 500 ||
    !Number.isSafeInteger(result.operators) ||
    (result.operators as number) < 0 ||
    (result.operators as number) > 500_000 ||
    result.expectedSize !== expectedSize
  ) {
    throw new BrokerError('Broker returned an invalid PDF validation result')
  }

  return {
    jobId,
    status: 'validated',
    pages: result.pages as number,
    operators: result.operators as number,
    expectedSize
  }
}

export async function processVideoFile(
  socketPath: string, filePath: string, expectedSize: number
) {
  const result = await sendFile(socketPath, '/v1/jobs/video', filePath, expectedSize, 24 * 1024 * 1024)
  const jobId = getSingleHeader(result.headers, 'x-worker-job-id')
  const width = parsePositiveIntegerHeader(result.headers, 'x-video-width')
  const height = parsePositiveIntegerHeader(result.headers, 'x-video-height')
  const sizeBytes = parsePositiveIntegerHeader(result.headers, 'content-length')
  const data = result.body
  if (!jobId || !UUID_PATTERN.test(jobId) || width < 2 || width > 1280 ||
    height < 2 || height > 1280 || result.contentType !== 'video/mp4' ||
    sizeBytes !== data.length || sizeBytes < 12 || data.toString('latin1', 4, 8) !== 'ftyp') {
    throw new BrokerError('Invalid video worker response')
  }
  return { jobId, mediaType: 'video/mp4' as const, sizeBytes, width, height, data }
}
