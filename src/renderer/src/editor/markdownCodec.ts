import { readTaskTiming, stripTaskTiming, writeTaskTiming, type TaskRepeat } from '../../../shared/utils/taskTiming'
import { readTable, tableHeader, writeTable } from './markdownTable'
import type { JSONContent } from '@tiptap/core'
import {
  extractAssetRelativePath,
  generateEntityId,
  isImageAsset,
  isVideoAsset
} from '../../../shared/utils/milestone'

export interface OutlineItem {
  level: number
  text: string
  index: number
}

const FRONTMATTER_RE = /^(\uFEFF?---[ \t]*\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$))/m
const BLOCK_ID_RE = /[ \t]+\^(\d{14}-[a-z0-9]{7})[ \t]*$/
const TASK_RE = /^([ \t]*)(?:[-+*]|\d+\.)[ \t]+\[([ xX-])\][ \t]+(.*)$/
const BULLET_RE = /^([ \t]*)[-*+][ \t]+(.*)$/
const ORDERED_RE = /^([ \t]*)\d+\.[ \t]+(.*)$/
const HEADING_RE = /^(#{1,6})[ \t]+(.*)$/
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const HR_RE = /^ {0,3}(?:-\s*-\s*-[-\s]*|\*\s*\*\s*\*[\*\s]*|_\s*_\s*_[_\s]*)$/
const IMAGE_LINE_RE = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)[ \t]*$/
const VIDEO_TAG_RE = /^<video\b[^>]*\bsrc=["']([^"']+)["'][^>]*>[\s\S]*?<\/video>[ \t]*$/i
const DUE_RE = /@due\((\d{4}-\d{2}-\d{2})\)/
const SCHEDULE_RE = /@schedule\((\d+),(\d+)\)/
const PRIORITY_RE = /@priority\(([0-3])\)/

export function splitFrontmatter(raw: string): { frontmatter: string; body: string } {
  const match = FRONTMATTER_RE.exec(raw)
  if (match && match.index === 0) {
    return {
      frontmatter: match[1],
      body: raw.slice(match[1].length)
    }
  }
  return { frontmatter: '', body: raw }
}

export function updateFrontmatterTags(frontmatter: string, tags: readonly string[]): string {
  const cleanTags = Array.from(
    new Set(tags.map(tag => tag.trim()).filter(Boolean))
  )
  const newline = frontmatter.includes('\r\n') ? '\r\n' : '\n'
  const yamlBlock =
    cleanTags.length === 0
      ? `tags: []${newline}`
      : `tags:${newline}${cleanTags.map(t => `  - ${JSON.stringify(t)}`).join(newline)}${newline}`

  if (!frontmatter) {
    return `---${newline}${yamlBlock}---${newline}`
  }

  const match = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*(?:\r?\n|$))/m.exec(frontmatter)
  if (!match) {
    return `---${newline}${yamlBlock}---${newline}`
  }

  const entryRe = /^tags:[^\r\n]*(?:\r?\n[ \t]+[^\r\n]*)*\r?\n?/m
  let inner = match[2].replace(entryRe, '')
  if (inner.length > 0 && !inner.endsWith('\n')) inner += newline
  return match[1] + inner + yamlBlock + match[3]
}

function normalizeStoredAssetPath(rawSrc: string): string {
  const trimmed = rawSrc.trim()
  if (/^https?:\/\/127\.0\.0\.1:\d+\/[^/]+\/assets\//i.test(trimmed)) {
    return extractAssetRelativePath(decodeURIComponent(trimmed))
  }
  if (trimmed.startsWith('../assets/')) {
    return trimmed.slice(3)
  }
  return trimmed
}

function stripTrailingBlockId(text: string): { clean: string; blockId: string | null } {
  const match = BLOCK_ID_RE.exec(text)
  if (!match) return { clean: text, blockId: null }
  return {
    clean: text.slice(0, match.index),
    blockId: match[1]
  }
}

export function parseInline(text: string): JSONContent[] {
  if (!text) return []
  const nodes: JSONContent[] = []
  let pos = 0

  const pushText = (value: string, marks?: JSONContent['marks']) => {
    if (!value) return
    const prev = nodes[nodes.length - 1]
    if (prev && prev.type === 'text' && JSON.stringify(prev.marks ?? null) === JSON.stringify(marks ?? null)) {
      prev.text = (prev.text ?? '') + value
      return
    }
    const node: JSONContent = { type: 'text', text: value }
    if (marks && marks.length > 0) node.marks = marks
    nodes.push(node)
  }

  const tokenRe =
    /(`+)(.+?)\1|(?<!\\)\[\[([^\]\r\n]+)\]\]|(?<!\\)\(\(([^)\r\n]+)\)\)|\{\{day:([^}\r\n]+)\}\}|\[([^\]\r\n]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|~~([^~]+)~~|\*([^*]+)\*|(?<![\\$])\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?![\d$])|\\([\\`*~$\[\]()<>!{}#_+-])/g

  for (const match of text.matchAll(tokenRe)) {
    const index = match.index ?? 0
    if (index > pos) {
      pushText(text.slice(pos, index))
    }

    if (match[1] !== undefined) {
      pushText(match[2], [{ type: 'code' }])
    } else if (match[3] !== undefined) {
      nodes.push({ type: 'wikiLink', attrs: { target: match[3].trim() } })
    } else if (match[4] !== undefined) {
      nodes.push({ type: 'blockRef', attrs: { blockId: match[4].trim() } })
    } else if (match[5] !== undefined) {
      nodes.push({ type: 'milestoneBadge', attrs: { milestoneId: match[5].trim() } })
    } else if (match[6] !== undefined && match[7] !== undefined) {
      pushText(match[6], [{ type: 'link', attrs: { href: match[7] } }])
    } else if (match[8] !== undefined) {
      pushText(match[8], [{ type: 'bold' }])
    } else if (match[9] !== undefined) {
      pushText(match[9], [{ type: 'strike' }])
    } else if (match[10] !== undefined) {
      pushText(match[10], [{ type: 'italic' }])
    } else if (match[11] !== undefined) {
      nodes.push({ type: 'mathInline', attrs: { formula: match[11] } })
    } else if (match[12] !== undefined) {
      pushText(match[12])
    }

    pos = index + match[0].length
  }

  if (pos < text.length) {
    pushText(text.slice(pos))
  }
  return nodes
}

function parseTaskContent(raw: string, stateChar: string): JSONContent {
  const { clean: withoutId, blockId } = stripTrailingBlockId(raw)
  const due = DUE_RE.exec(withoutId)?.[1] ?? null
  const scheduleMatch = SCHEDULE_RE.exec(withoutId)
  const schedule = scheduleMatch ? `${scheduleMatch[1]},${scheduleMatch[2]}` : null
  const priorityMatch = PRIORITY_RE.exec(withoutId)
  const priority = priorityMatch ? Number(priorityMatch[1]) : 0
  const status = stateChar === ' ' ? 'todo' : stateChar === '-' ? 'cancelled' : 'done'

  const timing = readTaskTiming(withoutId)
  const label = stripTaskTiming(withoutId)
    .replace(DUE_RE, '')
    .replace(SCHEDULE_RE, '')
    .replace(PRIORITY_RE, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()

  const inline = parseInline(label)
  return {
    type: 'taskItem',
    attrs: {
      checked: stateChar === 'x' || stateChar === 'X',
      status,
      blockId,
      dueDate: due,
      schedule,
      priority,
      ...timing
    },
    content: [
      {
        type: 'paragraph',
        ...(inline.length > 0 ? { content: inline } : {})
      }
    ]
  }
}

export function markdownToTipTap(body: string): JSONContent {
  const normalized = body.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  const docContent: JSONContent[] = []

  let i = 0
  while (i < lines.length) {
    const line = lines[i]

    // Blank line
    if (!line.trim()) {
      i++
      continue
    }

    // Fenced code block
    const fenceMatch = FENCE_RE.exec(line)
    if (fenceMatch) {
      const fence = fenceMatch[1]
      const lang = fenceMatch[2].trim() || null
      const codeLines: string[] = []
      i++
      while (i < lines.length) {
        const closeMatch = FENCE_RE.exec(lines[i])
        if (
          closeMatch &&
          closeMatch[1][0] === fence[0] &&
          closeMatch[1].length >= fence.length &&
          !closeMatch[2].trim()
        ) {
          i++
          break
        }
        codeLines.push(lines[i])
        i++
      }
      const codeText = codeLines.join('\n')
      docContent.push({
        type: 'codeBlock',
        attrs: { language: lang },
        ...(codeText ? { content: [{ type: 'text', text: codeText }] } : {})
      })
      continue
    }

    const singleFormula = /^\$\$(.+?)\$\$$/.exec(line.trim())
    if (singleFormula) {
      docContent.push({ type: 'mathBlock', attrs: { formula: singleFormula[1].trim() } })
      i++
      continue
    }
    if (line.trim() === '$$') {
      const close = lines.findIndex((text, index) => index > i && text.trim() === '$$')
      if (close > i) {
        docContent.push({ type: 'mathBlock', attrs: { formula: lines.slice(i + 1, close).join('\n') } })
        i = close + 1
        continue
      }
    }

    const table = readTable(lines, i, parseInline)
    if (table) {
      docContent.push(table.node)
      i = table.end
      continue
    }

    const savedList = /^\{\{list:(\d{14}-[a-z0-9]{7})\}\}$/.exec(line.trim())
    if (savedList) {
      docContent.push({ type: 'collectionBlock', attrs: { collectionId: savedList[1] } })
      i++
      continue
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      docContent.push({ type: 'horizontalRule' })
      i++
      continue
    }

    // Standalone image or video line
    const imageMatch = IMAGE_LINE_RE.exec(line)
    if (imageMatch) {
      const alt = imageMatch[1] ?? ''
      const src = normalizeStoredAssetPath(imageMatch[2])
      if (isVideoAsset(src)) {
        docContent.push({ type: 'localVideo', attrs: { src, title: alt } })
        i++
        continue
      }
      if (isImageAsset(src) || src.startsWith('assets/')) {
        docContent.push({ type: 'localImage', attrs: { src, alt } })
        i++
        continue
      }
    }

    const videoTagMatch = VIDEO_TAG_RE.exec(line)
    if (videoTagMatch) {
      const src = normalizeStoredAssetPath(videoTagMatch[1])
      docContent.push({ type: 'localVideo', attrs: { src, title: '' } })
      i++
      continue
    }

    // Heading
    const headingMatch = HEADING_RE.exec(line)
    if (headingMatch) {
      const level = headingMatch[1].length
      const { clean, blockId } = stripTrailingBlockId(headingMatch[2])
      const inline = parseInline(clean)
      docContent.push({
        type: 'heading',
        attrs: { level, blockId },
        ...(inline.length > 0 ? { content: inline } : {})
      })
      i++
      continue
    }

    // Blockquote
    if (/^>[ \t]?/.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^>[ \t]?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>[ \t]?/, ''))
        i++
      }
      const innerDoc = markdownToTipTap(quoteLines.join('\n'))
      docContent.push({
        type: 'blockquote',
        content:
          innerDoc.content && innerDoc.content.length > 0
            ? innerDoc.content
            : [{ type: 'paragraph' }]
      })
      continue
    }

    // Task list
    if (TASK_RE.test(line)) {
      const items: JSONContent[] = []
      while (i < lines.length) {
        const match = TASK_RE.exec(lines[i])
        if (!match) break
        items.push(parseTaskContent(match[3], match[2]))
        i++
      }
      docContent.push({ type: 'taskList', content: items })
      continue
    }

    // Bullet list
    if (BULLET_RE.test(line)) {
      const items: JSONContent[] = []
      while (i < lines.length && !TASK_RE.test(lines[i])) {
        const match = BULLET_RE.exec(lines[i])
        if (!match) break
        const { clean, blockId } = stripTrailingBlockId(match[2])
        const inline = parseInline(clean)
        items.push({
          type: 'listItem',
          attrs: { blockId },
          content: [{ type: 'paragraph', ...(inline.length > 0 ? { content: inline } : {}) }]
        })
        i++
      }
      docContent.push({ type: 'bulletList', content: items })
      continue
    }

    // Ordered list
    if (ORDERED_RE.test(line)) {
      const items: JSONContent[] = []
      while (i < lines.length && !TASK_RE.test(lines[i])) {
        const match = ORDERED_RE.exec(lines[i])
        if (!match) break
        const { clean, blockId } = stripTrailingBlockId(match[2])
        const inline = parseInline(clean)
        items.push({
          type: 'listItem',
          attrs: { blockId },
          content: [{ type: 'paragraph', ...(inline.length > 0 ? { content: inline } : {}) }]
        })
        i++
      }
      docContent.push({ type: 'orderedList', content: items })
      continue
    }

    // Paragraph (keep block-id-tagged lines standalone; join plain adjacent lines with hardBreak)
    const { clean: firstClean, blockId: firstBlockId } = stripTrailingBlockId(line)
    if (firstBlockId) {
      const inline = parseInline(firstClean)
      docContent.push({
        type: 'paragraph',
        attrs: { blockId: firstBlockId },
        ...(inline.length > 0 ? { content: inline } : {})
      })
      i++
      continue
    }

    const inlineNodes: JSONContent[] = [...parseInline(firstClean)]
    let trailingBlockId: string | null = null
    i++
    while (i < lines.length) {
      const next = lines[i]
      if (
        !next.trim() ||
        FENCE_RE.test(next) ||
        /^\s*\$\$/.test(next) ||
        tableHeader(next, lines[i + 1]) ||
        HR_RE.test(next) ||
        IMAGE_LINE_RE.test(next) ||
        VIDEO_TAG_RE.test(next) ||
        HEADING_RE.test(next) ||
        /^>[ \t]?/.test(next) ||
        TASK_RE.test(next) ||
        BULLET_RE.test(next) ||
        ORDERED_RE.test(next) ||
        /^\{\{list:\d{14}-[a-z0-9]{7}\}\}$/.test(next.trim())
      ) {
        break
      }
      const { clean, blockId } = stripTrailingBlockId(next)
      inlineNodes.push({ type: 'hardBreak' })
      inlineNodes.push(...parseInline(clean))
      i++
      if (blockId) { trailingBlockId = blockId; break }
    }
    docContent.push({
      type: 'paragraph',
      attrs: { blockId: trailingBlockId },
      ...(inlineNodes.length > 0 ? { content: inlineNodes } : {})
    })
  }

  return {
    type: 'doc',
    content: docContent.length > 0 ? docContent : [{ type: 'paragraph' }]
  }
}

function serializeInline(nodes: readonly JSONContent[] | undefined, tableCell = false): string {
  if (!nodes || nodes.length === 0) return ''
  let out = ''
  for (const node of nodes) {
    if (node.type === 'text') {
      let text = node.text ?? ''
      const marks = node.marks ?? []
      const codeMark = marks.find(m => m.type === 'code')
      if (codeMark) {
        out += '`' + text + '`'
        continue
      }
      if (tableCell) text = text.replace(/[\\`*~$\[\]()<>!{}#_+]/g, '\\$&')
      const linkMark = marks.find(m => m.type === 'link')
      if (linkMark && typeof linkMark.attrs?.href === 'string') {
        text = `[${text}](${linkMark.attrs.href})`
      }
      if (marks.some(m => m.type === 'bold')) text = `**${text}**`
      if (marks.some(m => m.type === 'italic')) text = `*${text}*`
      if (marks.some(m => m.type === 'strike')) text = `~~${text}~~`
      out += text
    } else if (node.type === 'hardBreak') {
      out += '\n'
    } else if (node.type === 'mathInline') {
      out += '$' + (node.attrs?.formula ?? '') + '$'
    } else if (node.type === 'wikiLink') {
      const target = typeof node.attrs?.target === 'string' ? node.attrs.target.trim() : ''
      if (target) out += `[[${target}]]`
    } else if (node.type === 'blockRef') {
      const blockId = typeof node.attrs?.blockId === 'string' ? node.attrs.blockId.trim() : ''
      if (blockId) out += `((${blockId}))`
    } else if (node.type === 'milestoneBadge') {
      const milestoneId =
        typeof node.attrs?.milestoneId === 'string' ? node.attrs.milestoneId.trim() : ''
      if (milestoneId) out += `{{day:${milestoneId}}}`
    }
  }
  return out
}

function appendBlockId(line: string, blockId: unknown): string {
  if (typeof blockId === 'string' && /^\d{14}-[a-z0-9]{7}$/.test(blockId)) {
    return `${line} ^${blockId}`
  }
  return line
}

function serializeTaskItem(node: JSONContent, indent: string): string[] {
  const attrs = node.attrs ?? {}
  const checked = Boolean(attrs.checked)
  const status = attrs.status === 'cancelled' && !checked ? 'cancelled' : checked ? 'done' : 'todo'
  const marker = status === 'done' ? 'x' : status === 'cancelled' ? '-' : ' '

  const paragraphs = (node.content ?? []).filter(child => child.type === 'paragraph')
  const nestedLists = (node.content ?? []).filter(child => child.type === 'taskList')

  const text = paragraphs.map(p => serializeInline(p.content)).join(' ').trim()
  const parts: string[] = [`${indent}- [${marker}] ${text}`]

  const priority = typeof attrs.priority === 'number' ? attrs.priority : 0
  if (priority > 0 && priority <= 3) parts.push(`@priority(${priority})`)
  if (typeof attrs.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(attrs.dueDate)) {
    parts.push(`@due(${attrs.dueDate})`)
  }
  if (typeof attrs.schedule === 'string' && /^\d+,\d+$/.test(attrs.schedule)) {
    parts.push(`@schedule(${attrs.schedule})`)
  }

  const timing = writeTaskTiming(attrs.repeat as TaskRepeat ?? null, attrs.remindBeforeMin ?? null, attrs.seriesId ?? null)
  if (timing) parts.push(timing.trim())

  const blockId =
    typeof attrs.blockId === 'string' && /^\d{14}-[a-z0-9]{7}$/.test(attrs.blockId)
      ? attrs.blockId
      : generateEntityId()
  parts.push(`^${blockId}`)

  const lines = [parts.join(' ')]
  for (const nested of nestedLists) {
    for (const child of nested.content ?? []) {
      lines.push(...serializeTaskItem(child, indent + '  '))
    }
  }
  return lines
}

function serializeListItem(node: JSONContent, prefix: string, indent: string): string[] {
  const children = node.content ?? []
  const firstPara = children.find(child => child.type === 'paragraph')
  const text = firstPara ? serializeInline(firstPara.content) : ''
  const lines = [appendBlockId(`${indent}${prefix}${text}`, node.attrs?.blockId)]
  for (const child of children) {
    if (child.type === 'bulletList') {
      for (const sub of child.content ?? []) {
        lines.push(...serializeListItem(sub, '- ', indent + '  '))
      }
    } else if (child.type === 'orderedList') {
      let idx = 1
      for (const sub of child.content ?? []) {
        lines.push(...serializeListItem(sub, `${idx++}. `, indent + '  '))
      }
    } else if (child.type === 'taskList') {
      for (const sub of child.content ?? []) {
        lines.push(...serializeTaskItem(sub, indent + '  '))
      }
    }
  }
  return lines
}

function serializeBlock(node: JSONContent): string {
  switch (node.type) {
    case 'paragraph': {
      const text = serializeInline(node.content)
      return text ? appendBlockId(text, node.attrs?.blockId) : ''
    }
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)))
      const prefix = '#'.repeat(level)
      const text = serializeInline(node.content)
      return appendBlockId(`${prefix} ${text}`, node.attrs?.blockId)
    }
    case 'mathBlock':
      return '$$\n' + (node.attrs?.formula ?? '') + '\n$$'
    case 'table':
      return writeTable(node, content => serializeInline(content, true))
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : ''
      const body = (node.content ?? []).map(c => c.text ?? '').join('')
      return `\`\`\`${lang}\n${body}\n\`\`\``
    }
    case 'blockquote': {
      const inner = (node.content ?? []).map(serializeBlock).filter(Boolean).join('\n')
      return inner
        .split('\n')
        .map(l => `> ${l}`)
        .join('\n')
    }
    case 'collectionBlock':
      return '{{list:' + String(node.attrs?.collectionId ?? '') + '}}'
    case 'horizontalRule':
      return '---'
    case 'localImage': {
      const src = normalizeStoredAssetPath(String(node.attrs?.src ?? ''))
      const alt = String(node.attrs?.alt ?? '')
      return `![${alt}](${src})`
    }
    case 'localVideo': {
      const src = normalizeStoredAssetPath(String(node.attrs?.src ?? ''))
      const title = String(node.attrs?.title ?? '')
      return `![${title}](${src})`
    }
    case 'taskList':
      return (node.content ?? []).flatMap(item => serializeTaskItem(item, '')).join('\n')
    case 'bulletList':
      return (node.content ?? []).flatMap(item => serializeListItem(item, '- ', '')).join('\n')
    case 'orderedList': {
      let idx = 1
      return (node.content ?? [])
        .flatMap(item => serializeListItem(item, `${idx++}. `, ''))
        .join('\n')
    }
    default:
      return serializeInline(node.content)
  }
}

export function tipTapToMarkdown(doc: JSONContent): string {
  const blocks = (doc.content ?? []).map(serializeBlock)
  const trimmed = blocks.filter((block, index) => block !== '' || index < blocks.length - 1)
  const joined = trimmed.join('\n\n').replace(/\n{3,}/g, '\n\n').trimEnd()
  return joined ? joined + '\n' : ''
}

export function extractOutline(doc: JSONContent): OutlineItem[] {
  const items: OutlineItem[] = []
  let index = 0
  for (const node of doc.content ?? []) {
    if (node.type === 'heading') {
      const level = Number(node.attrs?.level ?? 1)
      const text = serializeInline(node.content).trim()
      if (text) items.push({ level, text, index: index++ })
    }
  }
  return items
}
