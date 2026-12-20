export class InvalidAttachmentFilenameError extends Error {
  constructor() {
    super('Attachment filename is invalid')
    this.name = 'InvalidAttachmentFilenameError'
  }
}

const CONTROL_OR_FORMAT_CHARACTERS =
  /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu

export function sanitizeAttachmentFilename(input: string): string {
  if (typeof input !== 'string') {
    throw new InvalidAttachmentFilenameError()
  }

  const normalized = input.normalize('NFC')
  const basename = normalized.split(/[\\/]/u).pop() ?? ''

  const sanitized = basename
    .replace(CONTROL_OR_FORMAT_CHARACTERS, '')
    .trim()

  if (!sanitized) {
    throw new InvalidAttachmentFilenameError()
  }

  const characters = Array.from(sanitized)
  const filename = characters.slice(0, 255).join('').trim()

  if (!filename || filename === '.' || filename === '..') {
    throw new InvalidAttachmentFilenameError()
  }

  return filename
}
