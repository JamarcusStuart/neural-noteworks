import { randomBytes } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import {
  type FileHandle,
  link,
  lstat,
  open,
  rm
} from 'node:fs/promises'
import { join, resolve } from 'node:path'

const STORAGE_KEY_PATTERN = /^[a-f0-9]{64}$/
const DIRECTORY_MODE = 0o700
const FILE_MODE = 0o600

export class AttachmentStorageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AttachmentStorageError'
  }
}

export interface TemporaryAttachment {
  readonly path: string
  readonly handle: FileHandle
  readonly device: number
  readonly inode: number
}

export interface StoredAttachment {
  readonly key: string
  readonly path: string
}

export interface AttachmentStorage {
  readonly root: string
  readonly temporaryDirectory: string
  readonly objectsDirectory: string
  initialize(): Promise<void>
  createTemporary(): Promise<TemporaryAttachment>
  commitTemporary(temporary: TemporaryAttachment): Promise<StoredAttachment>
  openObject(key: string): Promise<FileHandle>
  removeTemporary(temporary: TemporaryAttachment): Promise<void>
  removeObject(key: string): Promise<void>
}

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  )
}

async function syncDirectory(path: string): Promise<void> {
  const handle = await open(
    path,
    fsConstants.O_RDONLY |
      fsConstants.O_DIRECTORY |
      fsConstants.O_NOFOLLOW
  )

  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

async function requirePrivateDirectory(path: string): Promise<void> {
  const info = await lstat(path)
  const currentUid = process.getuid?.()

  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (info.mode & 0o777) !== DIRECTORY_MODE ||
    (currentUid !== undefined && info.uid !== currentUid)
  ) {
    throw new AttachmentStorageError(
      'Storage directory has unsafe type, ownership, or permissions'
    )
  }
}

async function requireRealPathComponents(path: string): Promise<void> {
  let current = '/'

  for (const segment of path.split('/').filter(Boolean)) {
    current = join(current, segment)
    const info = await lstat(current)

    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new AttachmentStorageError(
        'Storage path contains a non-directory or symbolic link'
      )
    }
  }
}

export function createAttachmentStorage(
  rootDirectory: string
): AttachmentStorage {
  if (!rootDirectory || !rootDirectory.startsWith('/')) {
    throw new AttachmentStorageError(
      'Storage root must be an absolute path'
    )
  }

  const root = resolve(rootDirectory)
  const temporaryDirectory = join(root, 'tmp')
  const objectsDirectory = join(root, 'objects')

  async function initialize(): Promise<void> {
    await requireRealPathComponents(root)
    await requirePrivateDirectory(root)
    await requirePrivateDirectory(temporaryDirectory)
    await requirePrivateDirectory(objectsDirectory)
  }

  async function createTemporary(): Promise<TemporaryAttachment> {
    await initialize()

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const name = randomBytes(32).toString('hex')
      const path = join(temporaryDirectory, name)

      try {
        const handle = await open(
          path,
          fsConstants.O_WRONLY |
            fsConstants.O_CREAT |
            fsConstants.O_EXCL |
            fsConstants.O_NOFOLLOW,
          FILE_MODE
        )

        try {
          const info = await handle.stat()

          if (
            !info.isFile() ||
            (info.mode & 0o777) !== FILE_MODE ||
            (process.getuid !== undefined && info.uid !== process.getuid())
          ) {
            throw new AttachmentStorageError(
              'Temporary file has unsafe type, ownership, or permissions'
            )
          }

          return {
            path,
            handle,
            device: info.dev,
            inode: info.ino
          }
        } catch (error) {
          await handle.close()
          await rm(path, { force: true })
          throw error
        }
      } catch (error) {
        if (hasErrorCode(error, 'EEXIST')) {
          continue
        }

        throw error
      }
    }

    throw new AttachmentStorageError(
      'Could not allocate a temporary file'
    )
  }

  function validateTemporaryPath(temporary: TemporaryAttachment): void {
    const path = resolve(temporary.path)
    const prefix = `${temporaryDirectory}/`

    if (
      !path.startsWith(prefix) ||
      !STORAGE_KEY_PATTERN.test(path.slice(prefix.length)) ||
      path.slice(prefix.length).includes('/')
    ) {
      throw new AttachmentStorageError(
        'Temporary file is outside storage or has an invalid name'
      )
    }
  }

  async function commitTemporary(
    temporary: TemporaryAttachment
  ): Promise<StoredAttachment> {
    await initialize()
    validateTemporaryPath(temporary)

    await temporary.handle.sync()

    const handleInfo = await temporary.handle.stat()

    if (
      !handleInfo.isFile() ||
      handleInfo.dev !== temporary.device ||
      handleInfo.ino !== temporary.inode ||
      (handleInfo.mode & 0o777) !== FILE_MODE ||
      (process.getuid !== undefined && handleInfo.uid !== process.getuid())
    ) {
      throw new AttachmentStorageError(
        'Temporary file identity changed'
      )
    }

    await temporary.handle.close()

    const pathInfo = await lstat(temporary.path)

    if (
      !pathInfo.isFile() ||
      pathInfo.isSymbolicLink() ||
      pathInfo.dev !== temporary.device ||
      pathInfo.ino !== temporary.inode ||
      (pathInfo.mode & 0o777) !== FILE_MODE ||
      (process.getuid !== undefined && pathInfo.uid !== process.getuid())
    ) {
      throw new AttachmentStorageError(
        'Temporary path no longer identifies the created file'
      )
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const key = randomBytes(32).toString('hex')
      const destination = join(objectsDirectory, key)
      let linked = false
      let temporaryRemoved = false

      try {
        // link() is atomic and fails rather than replacing an existing object.
        await link(temporary.path, destination)
        linked = true

        await syncDirectory(objectsDirectory)

        await rm(temporary.path)
        temporaryRemoved = true

        await syncDirectory(temporaryDirectory)

        return { key, path: destination }
      } catch (error) {
        if (hasErrorCode(error, 'EEXIST') && !linked) {
          continue
        }

        if (linked) {
          let cleanupFailed = false

          try {
            await rm(destination, { force: true })
          } catch {
            cleanupFailed = true
          }

          try {
            await syncDirectory(objectsDirectory)
          } catch {
            cleanupFailed = true
          }

          if (cleanupFailed) {
            throw new AttachmentStorageError(
              'Attachment commit failed and rollback could not be confirmed; storage reconciliation is required'
            )
          }
        }

        if (temporaryRemoved) {
          throw new AttachmentStorageError(
            'Storage finalization failed; stored object was rolled back and upload must be retried'
          )
        }

        throw error
      }
    }

    throw new AttachmentStorageError(
      'Could not allocate an object key'
    )
  }

  async function openObject(key: string): Promise<FileHandle> {
    if (!STORAGE_KEY_PATTERN.test(key)) {
      throw new AttachmentStorageError(
        'Invalid attachment storage key'
      )
    }

    await initialize()

    const handle = await open(
      join(objectsDirectory, key),
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW
    )

    try {
      const info = await handle.stat()

      if (
      !info.isFile() ||
      (info.mode & 0o777) !== FILE_MODE ||
      (process.getuid !== undefined && info.uid !== process.getuid())
    ) {
        throw new AttachmentStorageError(
          'Stored object has unsafe type, ownership, or permissions'
        )
      }

      return handle
    } catch (error) {
      await handle.close()
      throw error
    }
  }

  async function removeTemporary(
    temporary: TemporaryAttachment
  ): Promise<void> {
    await initialize()
    validateTemporaryPath(temporary)

    await temporary.handle.close().catch(() => undefined)

    let info

    try {
      info = await lstat(temporary.path)
    } catch (error) {
      if (hasErrorCode(error, 'ENOENT')) {
        return
      }

      throw error
    }

    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.dev !== temporary.device ||
      info.ino !== temporary.inode ||
      (info.mode & 0o777) !== FILE_MODE ||
      (process.getuid !== undefined && info.uid !== process.getuid())
    ) {
      throw new AttachmentStorageError(
        'Temporary file identity, ownership, or permissions changed'
      )
    }

    await rm(temporary.path)
    await syncDirectory(temporaryDirectory)
  }

  async function removeObject(key: string): Promise<void> {
    if (!STORAGE_KEY_PATTERN.test(key)) {
      throw new AttachmentStorageError(
        'Invalid attachment storage key'
      )
    }

    await initialize()

    const path = join(objectsDirectory, key)

    let info

    try {
      info = await lstat(path)
    } catch (error) {
      if (hasErrorCode(error, 'ENOENT')) {
        return
      }

      throw error
    }

    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      (info.mode & 0o777) !== FILE_MODE ||
      (process.getuid !== undefined && info.uid !== process.getuid())
    ) {
      throw new AttachmentStorageError(
        'Stored object has unsafe type, ownership, or permissions'
      )
    }

    await rm(path)
    await syncDirectory(objectsDirectory)
  }

  return {
    root,
    temporaryDirectory,
    objectsDirectory,
    initialize,
    createTemporary,
    commitTemporary,
    openObject,
    removeTemporary,
    removeObject
  }
}
