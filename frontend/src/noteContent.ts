import {GridBlock,PrintBreak} from './GridBlock'
import type { JSONContent } from '@tiptap/core'
import { Extension, Mark, mergeAttributes } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Underline from '@tiptap/extension-underline'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import { TextStyle } from '@tiptap/extension-text-style'
import { generateJSON } from '@tiptap/html'

export const FONT_SIZES = new Set([10,11,12,13,14,15,16,17,18,19,20,21,22,24,26,28,30,32,36,40,44,48,56,64,72].map(n=>n+'px'))
export const FONT_FAMILIES = new Set([
  'Arial','Arial Black','Aptos','Bahnschrift','Book Antiqua','Calibri','Cambria','Candara','Century Gothic',
  'Comic Sans MS','Consolas','Constantia','Courier New','Franklin Gothic Medium','Garamond','Georgia',
  'Helvetica','Impact','Inter','Lucida Console','Lucida Sans Unicode','Monospace','Palatino Linotype',
  'Segoe UI','Tahoma','Times New Roman','Trebuchet MS','Verdana','system-ui','serif','sans-serif'
])
export const leading = ['1','1.15','1.3','1.5','1.75','2','2.5']
const TEXT_ALIGNMENTS = new Set(['left', 'center', 'right', 'justify'])

const isSafeColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

// CSSOM serializes opaque sRGB colors as rgb(r, g, b).
function hexColor(value: string): string | null {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value
  const match = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value)
  if (!match) return null
  const channels = match.slice(1).map(Number)
  return channels.every(n => n <= 255)
    ? '#' + channels.map(n => n.toString(16).padStart(2, '0')).join('')
    : null
}

const FontTextStyle = TextStyle.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      fontSize: {
        default: null,
        parseHTML: element => FONT_SIZES.has(element.style.fontSize) ? element.style.fontSize : null,
        renderHTML: attributes =>
          FONT_SIZES.has(attributes.fontSize) ? { style: `font-size: ${attributes.fontSize}` } : {},
      },
      fontFamily: {
        default: null,
        parseHTML: element => {
          const family = element.style.fontFamily.replaceAll('"', '')
          return [...FONT_FAMILIES].find(name => name.toLowerCase() === family.toLowerCase()) ?? null
        },
        renderHTML: attributes =>
          FONT_FAMILIES.has(attributes.fontFamily)
            ? { style: `font-family: ${attributes.fontFamily === 'Monospace' ? 'monospace' : attributes.fontFamily}` }
            : {},
      },
      color: {
        default: null,
        parseHTML: element => hexColor(element.style.color),
        renderHTML: attributes =>
          isSafeColor(attributes.color) ? { style: `color: ${attributes.color}` } : {},
      },
    }
  },
})

const TextAlignment = Extension.create({
  name: 'textAlignment',

  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        leading: {
          default:null,
          parseHTML: el=>leading.includes(el.style.lineHeight)?el.style.lineHeight:null,
          renderHTML: a=>leading.includes(a.leading)?{style:'line-height:'+a.leading}:{},
        },
        textAlign: {
          default: null,
          parseHTML: element => {
            const value = element.style.textAlign
            return TEXT_ALIGNMENTS.has(value) ? value : null
          },
          renderHTML: attributes =>
            TEXT_ALIGNMENTS.has(attributes.textAlign)
              ? { style: `text-align: ${attributes.textAlign}` }
              : {},
        },
      },
    }]
  },
})

function highlightStyle(value: unknown) {
  const color = isSafeColor(value) ? value : '#fff176'
  const [r, g, b] = [1, 3, 5].map(i => {
    const n = parseInt(color.slice(i, i + 2), 16) / 255
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  const ink = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000' : '#fff'
  return { style: `background-color: ${color}; color: ${ink}` }
}

const Highlight = Mark.create({
  priority: 110,
  name: 'highlight',

  addAttributes() {
    return {
      color: {
        default: '#fff176',
        parseHTML: element => {
          const color = element.style.backgroundColor
          return hexColor(color) ?? '#fff176'
        },
        renderHTML: attributes => highlightStyle(attributes.color),
      },
    }
  },

  parseHTML() {
    return [
      { tag: 'mark' },
      { tag: 'span[style]', consuming: false,
        getAttrs: element => hexColor(element.style.backgroundColor) ? {} : false },
    ]
  },

  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(HTMLAttributes), 0]
  },
})

export const noteExtensions = [
  GridBlock, PrintBreak,
  StarterKit.configure({ link: false, underline: false }),
  Underline,
  Link.configure({
    openOnClick: false,
    autolink: true,
    HTMLAttributes: {
      class: 'note-link',
      target: '_blank',
      rel: 'noopener noreferrer',
    },
  }),
  Image.configure({ inline: false, allowBase64: false }),
  FontTextStyle,
  TextAlignment,
  Highlight,
]

export type NoteContent = JSONContent

export function emptyNoteContent(): NoteContent {
  return {
    type: 'doc',
    content: [{ type: 'paragraph' }],
  }
}

function isNoteDocument(value: unknown): value is NoteContent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false

  const document = value as Record<string, unknown>
  return document.type === 'doc' &&
    (document.content === undefined || Array.isArray(document.content))
}

export function normalizeNoteContent(value: unknown): NoteContent {
  if (isNoteDocument(value)) return value

  if (typeof value === 'string') {
    const trimmed = value.trim()

    if (!trimmed) return emptyNoteContent()

    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (isNoteDocument(parsed)) return parsed
    } catch {
      // Legacy HTML or plain text follows.
    }

    const html = /<[a-z][\s\S]*>/i.test(value)
      ? value
      : value
          .split('\n')
          .map(line => `<p>${line
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;') || '<br>'}</p>`)
          .join('')

    try {
      return generateJSON(html, noteExtensions)
    } catch {
      return {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
      }
    }
  }

  return emptyNoteContent()
}
