import matter from 'gray-matter'
import { z } from 'zod'
import type { Block, DocumentInfo, Link, Task } from '../../shared/ipc-channels'
import { readTaskTiming, stripTaskTiming, writeTaskTiming, type TaskRepeat } from '../../shared/utils/taskTiming'
import { wikiTarget } from '../../shared/utils/wiki-links'
import { BackendError, newId } from '../storage/files'

const identifier = z.string().regex(/^\d{14}-[a-z0-9]{7}$/)
const metadata = z.object({
  id: identifier.optional(), title: z.string().optional(), tags: z.array(z.string()).default([])
})
const blockMarker = /[ \t]+\^(\d{14}-[a-z0-9]{7})[ \t]*$/
const taskMarker = /^([ \t]*(?:[-+*]|\d+\.)[ \t]+\[)([ xX-])(\][ \t]+)/
const dueMarker = /@due\((\d{4}-\d{2}-\d{2})\)/
const carryMarker = /@carry\(\d{14}-[a-z0-9]{7}\)/
const scheduleMarker = /@schedule\((\d+),(\d+)\)/
const priorityMarker = /@priority\(([0-3])\)/
const frontmatter = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*(?:\r?\n|$))/m

function header(content: string) {
  const match = frontmatter.exec(content)
  return match?.index === 0 ? match : null
}

function scalar(value: string) {
  return JSON.stringify(value)
}

export function setMetadata(content: string, key: 'id' | 'title', value: string) {
  const newline = content.includes('\r\n') ? '\r\n' : '\n'
  const match = header(content)
  const field = key + ': ' + scalar(value) + newline
  if (!match) return '---' + newline + field + '---' + newline + content
  // Insert a new scalar after removing the existing YAML field and its indented continuation.
  const entry = new RegExp('^' + key + ':[^\\r\\n]*(?:\\r?\\n[ \\t]+[^\\r\\n]*)*\\r?\\n', 'm')
  const yaml = match[2].replace(entry, '')
  return match[1] + yaml + field + match[3] + content.slice(match[0].length)
}

function sourceLines(content: string) {
  const parts = content.split(/(\r?\n)/)
  let offset = 0
  const headerLength = header(content)?.[0].length ?? 0
  let fence: string | undefined
  const lines: { text: string; index: number; offset: number }[] = []
  for (let index = 0; index < parts.length; index += 2) {
    const text = parts[index]
    const start = offset
    offset += text.length + (parts[index + 1]?.length ?? 0)
    if (start < headerLength) continue
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(text)
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined
      continue
    }
    if (marker) { fence = marker[1]; continue }
    lines.push({ text, index, offset: start })
  }
  return { parts, lines }
}

export function parseNote(input: string, relPath: string, expectedId?: string) {
  let fields: z.infer<typeof metadata>
  try {
    fields = metadata.parse(matter(input.replace(/^\uFEFF/, '')).data)
  } catch {
    throw new BackendError('INVALID_MARKDOWN', 'YAML Frontmatter 无效')
  }
  if (expectedId && fields.id && expectedId !== fields.id) {
    throw new BackendError('CONFLICT', '文档 ID 已经改变')
  }
  const id = fields.id ?? expectedId ?? newId()
  const original = fields.id ? input : setMetadata(input, 'id', id)
  const doc: DocumentInfo = {
    id, relPath, title: fields.title ?? relPath.split('/').at(-1)!.slice(0, -3),
    dailyDate: /^daily\/\d{4}\/(\d{4}-\d{2}-\d{2})\.md$/i.exec(relPath)?.[1] ?? null,
    tags: fields.tags
  }
  const { parts, lines } = sourceLines(original)
  const blocks: Block[] = []
  const tasks: Task[] = []
  const links: Link[] = []
  const badges: string[] = []
  const ids = new Set<string>()
  for (const { text, index } of lines) {
    const task = taskMarker.exec(text)
    const marker = blockMarker.exec(text)
    const blockId = marker?.[1] ?? (task ? newId() : null)
    const line = index / 2 + 1
    const type = task ? 'task' : /^\s*#/.test(text) ? 'heading' : /^\s*[-*+]\s/.test(text) ? 'list' : 'paragraph'
    if (blockId) {
      if (ids.has(blockId)) throw new BackendError('CONFLICT', '文档包含重复块 ID')
      ids.add(blockId)
      const body = text.replace(blockMarker, '').replace(taskMarker, '').replace(/^\s*#{1,6}\s+/, '').trim()
      const block = { id: blockId, docId: id, type, content: body, line }
      blocks.push(block)
      if (task) {
        if (!marker) parts[index] = text.trimEnd() + ' ^' + blockId + text.slice(text.trimEnd().length)
        const due = dueMarker.exec(body)?.[1]
        const schedule = scheduleMarker.exec(body)
        tasks.push({
          ...block, ...readTaskTiming(body), content: stripTaskTiming(body).replace(dueMarker, '').replace(scheduleMarker, '').replace(priorityMarker, '').replace(carryMarker, '').trim(),
          status: task[2] === ' ' ? 'todo' : task[2] === '-' ? 'cancelled' : 'done',
          priority: Number(priorityMarker.exec(body)?.[1] ?? 0),
          dueDate: due && z.iso.date().safeParse(due).success ? due : doc.dailyDate,
          scheduledStart: schedule ? Number(schedule[1]) : null,
          scheduledEnd: schedule ? Number(schedule[2]) : null
        })
      }
    }
    const prose = text.replace(/(\x60+).*?\1/g, '')
    for (const reference of prose.matchAll(/(?<!\\)(?:\[\[([^\]\r\n]+)\]\]|\(\(([^)\r\n]+)\)\))/g)) {
      links.push({ sourceDocId: id, sourceBlockId: blockId, kind: reference[1] ? 'doc' : 'block',
        target: reference[1] ? wikiTarget(reference[1]).target : reference[2].trim(), line })
    }
    for (const badge of prose.matchAll(/\{\{day:([^}]+)\}\}/g)) badges.push(badge[1])
  }
  return { doc, content: parts.join(''), blocks, tasks, links, badges }
}

export function instantiateTemplate(content: string) {
  const { parts, lines } = sourceLines(content)
  const ids = new Map<string, string>()
  for (const { text } of lines) {
    const id = blockMarker.exec(text)?.[1]
    if (!id) continue
    if (ids.has(id)) throw new BackendError('CONFLICT', '日记模板包含重复的块 ID')
    ids.set(id, newId())
  }
  const series = new Map<string, string>()
  for (const { text, index } of lines) {
    const originalSeries = taskMarker.test(text) ? readTaskTiming(text).seriesId : null
    let updated = text
    if (originalSeries) {
      const replacement = ids.get(originalSeries) ?? series.get(originalSeries) ?? newId()
      series.set(originalSeries, replacement)
      updated = text.replace('@series(' + originalSeries + ')', '@series(' + replacement + ')')
    }
    parts[index] = updated
      .replace(blockMarker, (marker, id: string) => marker.replace('^' + id, '^' + ids.get(id)))
      .replace(/(\x60+).*?\1|(?<!\\)\(\((\d{14}-[a-z0-9]{7})\)\)/g,
        (match, _code: string | undefined, id: string | undefined) =>
          id && ids.has(id) ? '((' + ids.get(id) + '))' : match)
  }
  return parts.join('')
}

export function referenceableBlocks(content: string) {
  const { lines } = sourceLines(content)
  const result: { type: string; content: string; line: number; id: string | null }[] = []
  let prose: typeof result[number] | undefined
  for (const { text, index } of lines) {
    const line = index / 2 + 1
    const id = blockMarker.exec(text)?.[1] ?? null
    const clean = text.replace(blockMarker, '').trim()
    const task = taskMarker.test(text)
    const heading = /^ {0,3}#{1,6}[ \t]+/.test(text)
    const eligible = clean && !/^(?:[ \t]{4}|\t|[ \t]*[>|<]|\s*[-*+] +|\s*\d+\.[ \t]+|\s*(?:!\[|\$\$|---|===|___))/.test(text) &&
      !/^\s*\|/.test(clean)
    if (task || heading) {
      result.push({ type: task ? 'task' : 'heading', content: clean.replace(taskMarker, '').replace(/^#{1,6}\s+/, ''), line, id })
      prose = undefined
    } else if (eligible) {
      if (prose && !prose.id && prose.line + 1 === line) {
        prose.line = line
        prose.content += '\n' + clean
        prose.id = id
      } else {
        prose = { type: 'paragraph', content: clean, line, id }
        result.push(prose)
      }
    } else prose = undefined
  }
  return result
}

export function bindBlock(content: string, line: number, id: string) {
  if (!referenceableBlocks(content).some(block => block.line === line && !block.id)) {
    throw new BackendError('CONFLICT', '正文已变化或此处无法建立块引用')
  }
  const { parts } = sourceLines(content)
  const index = (line - 1) * 2
  const text = parts[index]
  const body = text.trimEnd()
  parts[index] = body + ' ^' + id + text.slice(body.length)
  return parts.join('')
}

function mentionOffset(text: string, term: string) {
  if (!term) return -1
  const excluded = /\x60+.*?\x60+|\[\[[^\]]+\]\]|\(\([^)]+\)\)|!?\[[^\]]*\]\([^)]+\)|<[^>]+>|https?:\/\/\S+/g
  const ranges = Array.from(text.matchAll(excluded), item => [item.index, item.index + item[0].length])
  const haystack = text.toLowerCase()
  const query = term.toLowerCase()
  for (let index = haystack.indexOf(query); index >= 0; index = haystack.indexOf(query, index + query.length)) {
    if (ranges.some(([start, end]) => start < index + query.length && end > index)) continue
    // Avoid turning a substring of an English word into a mention.
    if (/^[a-z0-9_]/i.test(term) && /[a-z0-9_]/i.test(text[index - 1] ?? '')) continue
    if (/[a-z0-9_]$/i.test(term) && /[a-z0-9_]/i.test(text[index + term.length] ?? '')) continue
    return index
  }
  return -1
}

export function findMentions(content: string, term: string) {
  return sourceLines(content).lines.filter(({ text }) => mentionOffset(text, term) >= 0)
    .map(({ index, text }) => ({ line: index / 2 + 1, context: text.trim() }))
}

export function linkMention(content: string, term: string, line: number, reference: string) {
  const { parts, lines } = sourceLines(content)
  const source = lines.find(item => item.index / 2 + 1 === line)
  const offset = source ? mentionOffset(source.text, term) : -1
  if (!source || offset < 0) throw new BackendError('CONFLICT', '这处提及已变更，请重新查找')
  parts[source.index] = source.text.slice(0, offset) + '[[' + reference + ']]' + source.text.slice(offset + term.length)
  return parts.join('')
}

export function editTask(content: string, id: string, change: { done: boolean } | { date: string } | { startTime: number; endTime: number } | { clearSchedule: true } | { timing: { repeat: TaskRepeat | null; remindBeforeMin: number | null; seriesId: string | null; schedule?: { startTime: number; endTime: number } } }) {
  const { parts, lines } = sourceLines(content)
  const matches = lines.filter(({ text }) => taskMarker.test(text) && blockMarker.exec(text)?.[1] === id)
  if (matches.length !== 1) throw new BackendError('CONFLICT', '找不到唯一的源任务行')
  const { index, text } = matches[0]
  if ('done' in change) {
    parts[index] = text.replace(taskMarker, (_match, before: string, _state: string, after: string) =>
      before + (change.done ? 'x' : ' ') + after)
  } else if ('clearSchedule' in change) {
    parts[index] = text.replace(/[ \t]*@schedule\(\d+,\d+\)/, '').replace(/[ \t]*@remind\(\d{1,4}\)/, '')
  } else if ('timing' in change) {
    const timing = change.timing
    const cleaned = text.replace(/[ \t]*@(?:repeat\((?:daily|weekdays|weekly)\)|remind\(\d{1,4}\)|series\(\d{14}-[a-z0-9]{7}\))/g, '')
    const scheduled = timing.schedule ? ' @schedule(' + timing.schedule.startTime + ',' + timing.schedule.endTime + ')' : ''
    const base = timing.schedule ? cleaned.replace(/[ \t]*@schedule\(\d+,\d+\)/, '') : cleaned
    parts[index] = base.replace(blockMarker, marker => scheduled + writeTaskTiming(timing.repeat, timing.remindBeforeMin, timing.seriesId) + marker)
  } else {
    const marker = 'date' in change ? dueMarker : scheduleMarker
    const value = 'date' in change ? '@due(' + change.date + ')' :
      '@schedule(' + change.startTime + ',' + change.endTime + ')'
    parts[index] = marker.test(text) ? text.replace(marker, value) :
      text.replace(blockMarker, suffix => ' ' + value + suffix)
  }
  return parts.join('')
}

export function renameLinks(content: string, title: string, replacement: string) {
  const { parts, lines } = sourceLines(content)
  for (const { index, text } of lines) {
    parts[index] = text.replace(/(\x60+).*?\1|(?<!\\)\[\[([^\]\r\n]+)\]\]/g,
      (match, _code: string | undefined, target: string | undefined) =>
        target?.trim() === title ? '[[' + replacement + ']]' : match)
  }
  return parts.join('')
}
