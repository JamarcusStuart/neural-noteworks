import { validMedia } from './attachments/media.js'
import { z } from 'zod'

const MAX_CONTENT_BYTES = 1_000_000
const MAX_NODES = 20_000
const MAX_DEPTH = 50

const NODE_TYPES = new Set([
  'doc', 'paragraph', 'text', 'heading', 'blockquote',
  'bulletList', 'orderedList', 'listItem', 'codeBlock',
  'horizontalRule', 'hardBreak', 'image', 'noteMedia', 'deskGrid', 'printBreak'
])

const MARK_TYPES = new Set([
  'bold', 'italic', 'strike', 'code', 'underline', 'link', 'textStyle', 'highlight'
])

const FONT_SIZES = new Set([10,11,12,13,14,15,16,17,18,19,20,21,22,24,26,28,30,32,36,40,44,48,56,64,72].map(n=>n+'px'))
const FONT_FAMILIES = new Set([
  'Arial','Arial Black','Aptos','Bahnschrift','Book Antiqua','Calibri','Cambria','Candara','Century Gothic',
  'Comic Sans MS','Consolas','Constantia','Courier New','Franklin Gothic Medium','Garamond','Georgia',
  'Helvetica','Impact','Inter','Lucida Console','Lucida Sans Unicode','Monospace','Palatino Linotype',
  'Segoe UI','Tahoma','Times New Roman','Trebuchet MS','Verdana','system-ui','serif','sans-serif'
])
const leading = ['1','1.15','1.3','1.5','1.75','2','2.5']
const TEXT_ALIGNMENTS = new Set(['left', 'center', 'right', 'justify'])

function isSafeColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

const BLOCK_TYPES = new Set([
  'paragraph', 'heading', 'blockquote', 'bulletList',
  'orderedList', 'codeBlock', 'horizontalRule', 'image', 'noteMedia', 'deskGrid', 'printBreak'
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key))
}

function isSafeUrl(value: unknown, allowMailto = false): value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) return false
  try {
    const url = new URL(value)
    return url.protocol === 'http:' ||
      url.protocol === 'https:' ||
      (allowMailto && url.protocol === 'mailto:')
  } catch {
    return false
  }
}

function validateMark(
  mark: unknown,
  path: string,
  issue: (path: string, message: string) => void
): void {
  if (!isRecord(mark) || typeof mark.type !== 'string' ||
    !MARK_TYPES.has(mark.type) || !hasOnlyKeys(mark, ['type', 'attrs'])) {
    issue(path, 'Unsupported or malformed mark')
    return
  }

  if (mark.type === 'link') {
    if (!isRecord(mark.attrs) ||
      !hasOnlyKeys(mark.attrs, ['href', 'target', 'rel', 'class', 'title']) ||
      !isSafeUrl(mark.attrs.href, true) ||
      (mark.attrs.target !== undefined && mark.attrs.target !== null && mark.attrs.target !== '_blank') ||
      (mark.attrs.rel !== undefined && mark.attrs.rel !== null && mark.attrs.rel !== 'noopener noreferrer') ||
      (mark.attrs.class !== undefined && mark.attrs.class !== null && mark.attrs.class !== 'note-link') ||
      (mark.attrs.title !== undefined && mark.attrs.title !== null &&
        (typeof mark.attrs.title !== 'string' || mark.attrs.title.length > 500))) {
      issue(`${path}.attrs`, 'Invalid link attributes or URL')
    }
    return
  }

  if (mark.type === 'textStyle') {
    if (!isRecord(mark.attrs) ||
      !hasOnlyKeys(mark.attrs, ['fontSize', 'fontFamily', 'color']) ||
      (mark.attrs.fontSize !== undefined && mark.attrs.fontSize !== null &&
        (typeof mark.attrs.fontSize !== 'string' || !FONT_SIZES.has(mark.attrs.fontSize))) ||
      (mark.attrs.fontFamily !== undefined && mark.attrs.fontFamily !== null &&
        (typeof mark.attrs.fontFamily !== 'string' || !FONT_FAMILIES.has(mark.attrs.fontFamily))) ||
      (mark.attrs.color !== undefined && mark.attrs.color !== null &&
        !isSafeColor(mark.attrs.color))) {
      issue(`${path}.attrs`, 'Invalid text style attributes')
    }
    return
  }

  if (mark.type === 'highlight') {
    if (!isRecord(mark.attrs) ||
      !hasOnlyKeys(mark.attrs, ['color']) ||
      (mark.attrs.color !== undefined && mark.attrs.color !== null &&
        !isSafeColor(mark.attrs.color))) {
      issue(`${path}.attrs`, 'Invalid highlight color')
    }
    return
  }

  if (mark.attrs !== undefined &&
    (!isRecord(mark.attrs) || Object.keys(mark.attrs).length !== 0)) {
    issue(`${path}.attrs`, 'This mark does not accept attributes')
  }
}

function validateNode(
  node: unknown,
  depth: number,
  path: string,
  state: { count: number },
  issue: (path: string, message: string) => void,
  parentType: string
): void {
  if (!isRecord(node)) {
    issue(path, 'Node must be an object')
    return
  }

  state.count += 1
  if (state.count > MAX_NODES) {
    issue(path, 'Document contains too many nodes')
    return
  }
  if (depth > MAX_DEPTH) {
    issue(path, 'Document nesting is too deep')
    return
  }

  if (typeof node.type !== 'string' || !NODE_TYPES.has(node.type)) {
    issue(`${path}.type`, 'Unsupported node type')
    return
  }

  const type = node.type

  if (parentType === 'doc') {
    if (!BLOCK_TYPES.has(type)) {
      issue(path, 'Document children must be block nodes')
    }
  } else if (parentType === 'paragraph' || parentType === 'heading') {
    if (type !== 'text' && type !== 'hardBreak') {
      issue(path, 'Text blocks may only contain text and hard breaks')
    }
  } else if (parentType === 'blockquote' || parentType === 'listItem') {
    if (!BLOCK_TYPES.has(type) || type === 'listItem') {
      issue(path, 'Container must contain block nodes')
    }
  } else if (parentType === 'bulletList' || parentType === 'orderedList') {
    if (type !== 'listItem') issue(path, 'Lists may only contain list items')
  } else if (parentType === 'codeBlock') {
    if (type !== 'text') issue(path, 'Code blocks may only contain text')
  } else if (parentType !== 'root') {
    issue(path, 'This node cannot contain children')
  }

  const allowedNodeKeys = type === 'text'
    ? ['type', 'text', 'marks']
    : ['type', 'attrs', 'content']

  if (!hasOnlyKeys(node, allowedNodeKeys)) {
    issue(path, 'Unexpected node properties')
  }

  if (type === 'text') {
    if (typeof node.text !== 'string' || node.text.length === 0) {
      issue(`${path}.text`, 'Text nodes must contain non-empty text')
    }
  } else if (node.text !== undefined) {
    issue(`${path}.text`, 'Only text nodes may contain text')
  }

  if((type==='paragraph'||type==='heading')&&isRecord(node.attrs)&&node.attrs.leading!=null&&
    (typeof node.attrs.leading!=='string'||!leading.includes(node.attrs.leading))) issue(path,'Invalid line spacing')
  if(type==='deskGrid'){
    const a=node.attrs
    if(!isRecord(a)||!hasOnlyKeys(a,['mode','title','rows','ink'])||
      !['table','bar','line'].includes(String(a.mode))||typeof a.mode!=='string'||
      typeof a.title!=='string'||a.title.length>120||!isSafeColor(a.ink)||
      !Array.isArray(a.rows)||a.rows.length<2||a.rows.length>51||
      !Array.isArray(a.rows[0])||a.rows[0].length<1||a.rows[0].length>12){
      issue(path,'Invalid table or chart')
    }else{
      const cols=a.rows[0].length
      if(a.rows.some((r,i)=>!Array.isArray(r)||r.length!==cols||
        r.some(v=>typeof v!=='string'||v.length>500||v.includes('\0'))||
        (a.mode!=='table'&&(cols!==2||(i>0&&(!String(r[1]).trim()||!Number.isFinite(Number(r[1]))||Math.abs(Number(r[1]))>1e10)))))) issue(path,'Invalid cells')
    }
  } else if (type === 'heading') {
    if (!isRecord(node.attrs) ||
      !hasOnlyKeys(node.attrs, ['level', 'textAlign','leading']) ||
      ![1, 2, 3, 4, 5, 6].includes(node.attrs.level as number) ||
      (node.attrs.textAlign !== undefined && node.attrs.textAlign !== null &&
        (typeof node.attrs.textAlign !== 'string' || !TEXT_ALIGNMENTS.has(node.attrs.textAlign)))) {
      issue(`${path}.attrs`, 'Invalid heading attributes')
    }
  } else if (type === 'paragraph') {
    if (node.attrs !== undefined &&
      (!isRecord(node.attrs) ||
        !hasOnlyKeys(node.attrs, ['textAlign','leading']) ||
        (node.attrs.textAlign !== undefined && node.attrs.textAlign !== null &&
          (typeof node.attrs.textAlign !== 'string' || !TEXT_ALIGNMENTS.has(node.attrs.textAlign))))) {
      issue(`${path}.attrs`, 'Invalid paragraph attributes')
    }
  } else if (type === 'orderedList') {
    if (node.attrs !== undefined &&
      (!isRecord(node.attrs) ||
        !hasOnlyKeys(node.attrs, ['start', 'type']) ||
        (node.attrs.start !== undefined &&
          (!Number.isInteger(node.attrs.start) || (node.attrs.start as number) < 1)) ||
        (node.attrs.type !== undefined && node.attrs.type !== null &&
          !['1', 'a', 'A', 'i', 'I'].includes(node.attrs.type as string)))) {
      issue(`${path}.attrs`, 'Invalid ordered list attributes')
    }
  } else if (type === 'codeBlock') {
    if (node.attrs !== undefined &&
      (!isRecord(node.attrs) ||
        !hasOnlyKeys(node.attrs, ['language']) ||
        (node.attrs.language !== undefined && node.attrs.language !== null &&
          (typeof node.attrs.language !== 'string' ||
            !/^[a-zA-Z0-9_+#.-]{1,32}$/.test(node.attrs.language))))) {
      issue(`${path}.attrs`, 'Invalid code block attributes')
    }
  } else if (type === 'noteMedia') {
    if (!isRecord(node.attrs) || !validMedia(node.attrs)) {
      issue(`${path}.attrs`, 'Invalid media attachment or layout')
    }
  } else if (type === 'image') {
    if (!isRecord(node.attrs) ||
      !hasOnlyKeys(node.attrs, ['src', 'alt', 'title', 'width', 'height']) ||
      !isSafeUrl(node.attrs.src) ||
      (node.attrs.alt !== undefined && node.attrs.alt !== null &&
        (typeof node.attrs.alt !== 'string' || node.attrs.alt.length > 500)) ||
      (node.attrs.title !== undefined && node.attrs.title !== null &&
        (typeof node.attrs.title !== 'string' || node.attrs.title.length > 500)) ||
      (node.attrs.width !== undefined && node.attrs.width !== null &&
        (!Number.isInteger(node.attrs.width) || (node.attrs.width as number) < 1 || (node.attrs.width as number) > 10000)) ||
      (node.attrs.height !== undefined && node.attrs.height !== null &&
        (!Number.isInteger(node.attrs.height) || (node.attrs.height as number) < 1 || (node.attrs.height as number) > 10000))) {
      issue(`${path}.attrs`, 'Invalid image attributes or URL')
    }
  } else if (!['heading', 'paragraph', 'orderedList', 'codeBlock', 'image'].includes(type) &&
    node.attrs !== undefined &&
    (!isRecord(node.attrs) || Object.keys(node.attrs).length !== 0)) {
    issue(`${path}.attrs`, 'This node does not accept attributes')
  }

  if (node.marks !== undefined) {
    if (type !== 'text') {
      issue(`${path}.marks`, 'Only text nodes may contain marks')
    } else if (!Array.isArray(node.marks)) {
      issue(`${path}.marks`, 'Marks must be an array')
    } else {
      node.marks.forEach((mark, index) =>
        validateMark(mark, `${path}.marks[${index}]`, issue)
      )
    }
  }

  const leafTypes = new Set(['text', 'image', 'noteMedia', 'deskGrid', 'printBreak', 'horizontalRule', 'hardBreak'])
  if (leafTypes.has(type)) {
    if (node.content !== undefined) issue(`${path}.content`, 'Leaf nodes cannot contain children')
    return
  }

  if (node.content !== undefined) {
    if (!Array.isArray(node.content)) {
      issue(`${path}.content`, 'Node content must be an array')
    } else {
      if (['doc', 'blockquote', 'bulletList', 'orderedList', 'listItem'].includes(type) &&
        node.content.length === 0) {
        issue(`${path}.content`, 'This node requires at least one child')
      }

      if (type === 'listItem' && node.content[0]?.type !== 'paragraph') {
        issue(`${path}.content[0]`, 'List items must begin with a paragraph')
      }

      node.content.forEach((child, index) =>
        validateNode(child, depth + 1, `${path}.content[${index}]`, state, issue, type)
      )
    }
  } else if (['doc', 'blockquote', 'bulletList', 'orderedList', 'listItem'].includes(type)) {
    issue(`${path}.content`, 'This node requires child content')
  }
}

export const noteContentSchema = z.json().superRefine((value, ctx) => {
  const issue = (path: string, message: string) => {
    ctx.addIssue({
      code: 'custom',
      path: path.split('.'),
      message
    })
  }

  if (!isRecord(value) || value.type !== 'doc' ||
    !Array.isArray(value.content) || value.content.length === 0 ||
    !hasOnlyKeys(value, ['type', 'content'])) {
    issue('content', 'Note content must be a valid TipTap document')
    return
  }

  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > MAX_CONTENT_BYTES) {
    issue('content', 'Note content exceeds the 1 MB limit')
    return
  }

  const state = { count: 0 }
  validateNode(value, 0, 'content', state, issue, 'root')
})
