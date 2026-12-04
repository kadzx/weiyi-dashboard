import { z } from 'zod'
import { BackendError } from './files'

export const entityId = z.string().regex(/^\d{14}-[a-z0-9]{7}$/)
const block = z.object({
  type: z.enum(['heading', 'list', 'paragraph', 'code', 'blank']),
  id: entityId.nullable(),
  source: z.string()
})
export const documentFormat = z.object({
  version: z.literal(1),
  id: entityId,
  frontmatter: z.string(),
  blocks: z.array(block)
})
export type StoredDocument = z.infer<typeof documentFormat>

// Keep each block's Markdown source losslessly, including syntax the editor does not model.
export function encodeDocument(id: string, markdown: string): StoredDocument {
  const header = /^(?:\uFEFF)?---[ \t]*\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$)/m.exec(markdown)
  const frontmatter = header?.index === 0 ? header[0] : ''
  const lines = markdown.slice(frontmatter.length).match(/[^\r\n]*(?:\r\n|\n|\r)|[^\r\n]+$/g) ?? []
  const blocks: StoredDocument['blocks'] = []
  let fence: string | undefined
  for (const line of lines) {
    const text = line.replace(/[\r\n]+$/, '')
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(text)
    if (fence) {
      blocks[blocks.length - 1].source += line
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined
      continue
    }
    if (marker) {
      fence = marker[1]
      blocks.push({ type: 'code', id: null, source: line })
      continue
    }
    const id = /\s\^(\d{14}-[a-z0-9]{7})[ \t]*$/.exec(text)?.[1] ?? null
    const type = !text.trim() ? 'blank' : /^\s*#{1,6}\s/.test(text) ? 'heading' :
      /^\s*(?:[-*+]|\d+\.)\s/.test(text) ? 'list' : 'paragraph'
    blocks.push({ type, id, source: line })
  }
  return { version: 1, id, frontmatter, blocks }
}

export function decodeDocument(document: StoredDocument): string {
  return document.frontmatter + document.blocks.map(item => item.source).join('')
}

export function parseDocument(raw: string, id: string) {
  try {
    const doc = documentFormat.parse(JSON.parse(raw))
    if (doc.id !== id) throw new Error('文档 ID 与文件名不一致')
    return doc
  } catch {
    throw new BackendError('INVALID_DATA', '结构化文档无法读取：' + id)
  }
}
