type JsonObject = Record<string, unknown>

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function requireRecord(value: unknown, message: string): JsonObject {
  if (!isRecord(value)) throw new Error(message)
  return value
}

function requireReference(value: unknown, message: string): string {
  if (typeof value !== 'string' || !/^\d+ \d+ R$/.test(value)) {
    throw new Error(message)
  }
  return value
}

export function validateQpdfJson(parsed: unknown): void {
  const root = requireRecord(parsed, 'PDF structural inspection returned an invalid document')

  if (root.version !== 2) {
    throw new Error('Unsupported QPDF JSON version')
  }

  const encryption = requireRecord(
    root.encrypt,
    'PDF encryption metadata is missing or invalid'
  )

  if (encryption.encrypted !== false) {
    throw new Error('Encrypted PDFs are not accepted')
  }

  if (!Array.isArray(root.qpdf) || root.qpdf.length !== 2) {
    throw new Error('PDF object graph is missing or invalid')
  }

  const metadata = requireRecord(
    root.qpdf[0],
    'PDF object metadata is missing or invalid'
  )

  if (
    metadata.jsonversion !== 2 ||
    typeof metadata.pdfversion !== 'string' ||
    !/^\d+\.\d+$/.test(metadata.pdfversion) ||
    !Number.isSafeInteger(metadata.maxobjectid) ||
    (metadata.maxobjectid as number) < 1
  ) {
    throw new Error('PDF object metadata is invalid')
  }

  const objects = requireRecord(
    root.qpdf[1],
    'PDF object table is missing or invalid'
  )

  const trailerEntry = requireRecord(
    objects.trailer,
    'PDF trailer is missing or invalid'
  )

  const trailer = requireRecord(
    trailerEntry.value,
    'PDF trailer dictionary is missing or invalid'
  )

  const rootReference = requireReference(
    trailer['/Root'],
    'PDF trailer root reference is invalid'
  )

  const objectPattern = /^obj:(\d+) (\d+) R$/
  const objectIds = new Set<string>()

  for (const key of Object.keys(objects)) {
    if (key === 'trailer') continue

    const match = objectPattern.exec(key)
    if (!match) throw new Error('PDF object table contains an invalid key')

    const objectNumber = Number(match[1])
    const generationNumber = Number(match[2])

    if (
      !Number.isSafeInteger(objectNumber) ||
      objectNumber < 1 ||
      objectNumber > (metadata.maxobjectid as number)
    ) {
      throw new Error('PDF object number is outside the permitted range')
    }

    if (
      !Number.isSafeInteger(generationNumber) ||
      generationNumber < 0 ||
      generationNumber > 65535
    ) {
      throw new Error('PDF object generation number is outside the permitted range')
    }

    if (objectIds.has(key)) throw new Error('Duplicate PDF object')
    objectIds.add(key)

    const entry = requireRecord(objects[key], 'PDF object entry is invalid')

    if (Object.hasOwn(entry, 'value') === Object.hasOwn(entry, 'stream')) {
      throw new Error('PDF object must contain exactly one value or stream')
    }

    if (Object.hasOwn(entry, 'stream')) {
      const stream = requireRecord(entry.stream, 'PDF stream object is invalid')
      requireRecord(stream.dict, 'PDF stream dictionary is invalid')
    }
  }

  function getObject(reference: string): JsonObject {
    const key = `obj:${reference}`
    const entry = objects[key]

    if (!entry) throw new Error('PDF contains an unresolved indirect reference')

    return requireRecord(entry, 'PDF indirect object is invalid')
  }

  const catalogEntry = getObject(rootReference)
  const catalog = requireRecord(
    catalogEntry.value,
    'PDF catalog object is invalid'
  )

  if (catalog['/Type'] !== '/Catalog') {
    throw new Error('PDF trailer root does not reference a catalog')
  }

  const pagesReference = requireReference(
    catalog['/Pages'],
    'PDF catalog pages reference is invalid'
  )
  const pagesEntry = getObject(pagesReference)
  const pages = requireRecord(
    pagesEntry.value,
    'PDF pages tree root is invalid'
  )

  if (pages['/Type'] !== '/Pages') {
    throw new Error('PDF catalog does not reference a pages tree')
  }

  const visited = new WeakSet<object>()
  const actionTypes = new Set([
    '/GoTo', '/GoToR', '/GoToE', '/Launch', '/Thread', '/URI',
    '/Sound', '/Movie', '/Hide', '/Named', '/SubmitForm',
    '/ResetForm', '/ImportData', '/JavaScript', '/SetOCGState',
    '/Rendition', '/Trans', '/GoTo3DView'
  ])

  const MAX_PDF_JSON_DEPTH = 128

  function inspect(value: unknown, depth = 0): void {
    if (depth > MAX_PDF_JSON_DEPTH) {
      throw new Error('PDF object graph nesting exceeds the permitted depth')
    }

    if (!value || typeof value !== 'object') return
    if (visited.has(value)) return
    visited.add(value)

    if (Array.isArray(value)) {
      for (const item of value) inspect(item, depth + 1)
      return
    }

    const dictionary = value as JsonObject

    if (Object.hasOwn(dictionary, '/OpenAction')) {
      throw new Error('PDF automatic open actions are not accepted')
    }

    if (Object.hasOwn(dictionary, '/AA')) {
      throw new Error('PDF additional actions are not accepted')
    }

    if (dictionary['/Type'] === '/Action') {
      throw new Error('PDF action dictionaries are not accepted')
    }

    const actionType = dictionary['/S']

    if (typeof actionType === 'string' && actionTypes.has(actionType)) {
      throw new Error('PDF action dictionaries are not accepted')
    }

    for (const item of Object.values(dictionary)) inspect(item, depth + 1)
  }

  inspect(root.qpdf)

  function validateReferences(value: unknown, depth = 0): void {
    if (depth > MAX_PDF_JSON_DEPTH) {
      throw new Error('PDF reference graph nesting exceeds the permitted depth')
    }

    if (typeof value === 'string') {
      if (/^\d+ \d+ R$/.test(value) && !Object.hasOwn(objects, `obj:${value}`)) {
        throw new Error('PDF contains an unresolved indirect reference')
      }
      return
    }

    if (!value || typeof value !== 'object') return

    if (Array.isArray(value)) {
      for (const item of value) validateReferences(item, depth + 1)
      return
    }

    for (const item of Object.values(value)) validateReferences(item, depth + 1)
  }

  validateReferences(root.qpdf[1])
}
