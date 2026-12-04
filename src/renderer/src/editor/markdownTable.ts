import type { JSONContent } from '@tiptap/core'

export const tableSizeLimits = { rows: 100, cols: 30 }

export function validTableSize(rows: number, cols: number) {
  return Number.isInteger(rows) && rows >= 1 && rows <= tableSizeLimits.rows &&
    Number.isInteger(cols) && cols >= 1 && cols <= tableSizeLimits.cols
}

export type Alignment = 'left' | 'center' | 'right' | null

function splitRow(line: string | undefined) {
  if (!line?.includes('|')) return null
  let source = line.trim()
  if (source.startsWith('|')) source = source.slice(1)
  const cells: string[] = []
  let cell = ''
  for (let i = 0; i < source.length; i++) {
    const character = source[i]
    if (character === '\\' && (source[i + 1] === '|' || source[i + 1] === '\\')) {
      cell += source[++i]
    } else if (character === '|') {
      cells.push(cell.trim())
      cell = ''
      if (i === source.length - 1) return cells
    } else cell += character
  }
  cells.push(cell.trim())
  return cells
}

export function tableHeader(line: string, delimiter: string | undefined) {
  const cells = splitRow(line)
  const rules = splitRow(delimiter)
  if (!cells?.length || rules?.length !== cells.length || !rules.every(rule => /^:?-{3,}:?$/.test(rule))) return null
  const alignments = rules.map<Alignment>(rule =>
    rule.startsWith(':') ? (rule.endsWith(':') ? 'center' : 'left') : (rule.endsWith(':') ? 'right' : null)
  )
  return { cells, alignments }
}

type InlineParser = (value: string) => JSONContent[]
export function buildTable(rows: string[][], alignments: Alignment[], parse: InlineParser): JSONContent {
  return {
    type: 'table',
    content: rows.map((row, index) => ({
      type: 'tableRow',
      content: row.map((value, col) => {
        const content = parse(value)
        return {
          type: index === 0 ? 'tableHeader' : 'tableCell',
          attrs: { textAlign: alignments[col] ?? null },
          content: [{ type: 'paragraph', ...(content.length ? { content } : {}) }]
        }
      })
    }))
  }
}

export function readTable(lines: string[], start: number, parse: InlineParser) {
  const header = tableHeader(lines[start], lines[start + 1])
  if (!header) return null
  const rows = [header.cells]
  let end = start + 2
  while (end < lines.length) {
    const cells = splitRow(lines[end])
    if (!cells || /^\s*(?:#{1,6}\s|>|(?:[-+*]|\d+\.)\s)/.test(lines[end])) break
    rows.push(Array.from({ length: Math.max(header.cells.length, cells.length) }, (_, i) => cells[i] ?? ''))
    end++
  }
  const width = Math.max(...rows.map(row => row.length))
  const parseCell = (value: string) => value.split(/(?<!\\)<br\s*\/?>/i).flatMap((line, index) =>
    index ? [{ type: 'hardBreak' }, ...parse(line)] : parse(line)
  )
  return {
    end,
    node: buildTable(rows.map(row => Array.from({ length: width }, (_, i) => row[i] ?? '')), header.alignments, parseCell)
  }
}

export function writeTable(node: JSONContent, serialize: (content?: JSONContent[]) => string) {
  const rows = node.content ?? []
  if (!rows.length) return ''
  const width = Math.max(...rows.map(row => row.content?.length ?? 0))
  const format = (cells: string[]) => '| ' + cells.join(' | ') + ' |'
  const dividers = Array.from({ length: width }, (_, col) => {
    const align = rows[0].content?.[col]?.attrs?.textAlign
    return align === 'left' ? ':---' : align === 'right' ? '---:' : align === 'center' ? ':---:' : '---'
  })
  const lines = rows.map(row => format(Array.from({ length: width }, (_, col) =>
    (row.content?.[col]?.content ?? []).map(block => serialize(block.content)).join('\n')
      .replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n/g, '<br>')
  )))
  lines.splice(1, 0, format(dividers))
  return lines.join('\n')
}

export function readClipboardTable(text: string, parse: InlineParser) {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  const lines = normalized.split('\n')
  const markdown = lines.length > 1 && readTable(lines, 0, parse)
  if (markdown && markdown.end === lines.length) return markdown.node
  const first = lines[0].split('\t')
  if (first.length < 2 || lines.length < 2) return null
  const rows = lines.map(line => line.split('\t'))
  if (!rows.every(row => row.length === first.length)) return null
  return buildTable(rows, [], value => value ? [{ type: 'text', text: value }] : [])
}
