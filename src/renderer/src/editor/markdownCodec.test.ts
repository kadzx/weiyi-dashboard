import { describe, expect, it } from 'vitest'
import {
  extractOutline,
  markdownToTipTap,
  splitFrontmatter,
  tipTapToMarkdown,
  updateFrontmatterTags
} from './markdownCodec'

describe('markdownCodec', () => {
  it('preserves YAML frontmatter and updates tags cleanly', () => {
    const raw = '---\nid: "20261204110000-abc1234"\ntitle: "测试"\n---\n正文\n'
    const { frontmatter, body } = splitFrontmatter(raw)
    expect(frontmatter).toBe('---\nid: "20261204110000-abc1234"\ntitle: "测试"\n---\n')
    expect(body).toBe('正文\n')

    const updated = updateFrontmatterTags(frontmatter, ['阅读', '计划', '阅读'])
    expect(updated).toContain('id: "20261204110000-abc1234"')
    expect(updated).toContain('tags:\n  - "阅读"\n  - "计划"\n')
  })

  it('round-trips tasks with status, priority, dueDate, schedule and blockId', () => {
    const md =
      '- [ ] 买菜 @priority(2) @due(2026-12-04) @schedule(100,200) ^20261204110000-a1b2c3d\n' +
      '- [x] 完成报告 ^20261204110001-e5f6g7h\n'
    const doc = markdownToTipTap(md)
    const first = tipTapToMarkdown(doc)
    const second = tipTapToMarkdown(markdownToTipTap(first))
    expect(first).toBe(md)
    expect(second).toBe(md)
  })

  it('preserves recurrence metadata and reminder time', () => {
    const raw = '- [ ] 每日总结 @schedule(100,200) @repeat(daily) @remind(0) @series(20261204110000-a1b2c3d) ^20261204110000-a1b2c3d\n'
    const doc = markdownToTipTap(raw)
    expect(doc.content?.[0]?.content?.[0]?.attrs).toMatchObject({ repeat: 'daily', remindBeforeMin: 0 })
    expect(tipTapToMarkdown(doc)).toBe(raw)
  })

  it('preserves escaped dollar signs within inline LaTeX', () => {
    const formula = '\\text{\\$10}'
    const raw = '单价 $' + formula + '$\n'
    const document = markdownToTipTap(raw)
    expect(document.content?.[0]?.content?.[1]).toMatchObject({ type: 'mathInline', attrs: { formula } })
    expect(tipTapToMarkdown(document)).toBe(raw)
  })

  it('round-trips aligned tables, escaped pipes, rich cell content and formulas', () => {
    const raw = [
      '## 指标',
      '',
      '变量 $x^2$',
      '',
      '| 项目 | 值 | 条件 |',
      '| :--- | :---: | ---: |',
      '| **对象** | 之一\\|之二<br>备注 | ' + String.fromCharCode(96) + 'a\\|b' + String.fromCharCode(96) + ' |',
      '',
      '$$',
      '\\sum_{k=1}^n k',
      '$$',
      ''
    ].join('\n')
    const doc = markdownToTipTap(raw)
    const table = doc.content?.find(node => node.type === 'table')
    expect(table?.content?.[0]?.content?.map(cell => cell.attrs?.textAlign)).toEqual(['left', 'center', 'right'])
    expect(table?.content?.[1]?.content?.[1]?.content?.[0]?.content?.map(node => node.type)).toEqual(['text', 'hardBreak', 'text'])
    expect(doc.content?.[1]?.content?.[1]?.type).toBe('mathInline')
    expect(doc.content?.at(-1)?.type).toBe('mathBlock')
    expect(tipTapToMarkdown(doc)).toBe(raw)
  })

  it('round-trips WikiLink, BlockRef, MilestoneBadge and ignores code fences', () => {
    const md =
      '## 今日总结 ^20261204110002-111aaaa\n\n' +
      '参考 [[项目计划]] 与 ((20261204110000-a1b2c3d))，以及 {{day:20261204113000-m9k2x1p}}\n\n' +
      '```md\n[[不应被解析]] {{day:123}}\n```\n'
    const doc = markdownToTipTap(md)
    expect(extractOutline(doc)).toEqual([{ level: 2, text: '今日总结', index: 0 }])
    expect(tipTapToMarkdown(doc)).toBe(md)
  })

  it('keeps stored image and video paths relative and strips localhost media prefixes', () => {
    const md =
      '![截图](../assets/20261204110000-12345678.png)\n\n' +
      '![演示](http://127.0.0.1:54321/abc/assets/20261204110001-87654321.mp4)\n'
    const doc = markdownToTipTap(md)
    expect(doc.content?.[0]?.type).toBe('localImage')
    expect(doc.content?.[1]?.type).toBe('localVideo')
    expect(tipTapToMarkdown(doc)).toBe(
      '![截图](assets/20261204110000-12345678.png)\n\n![演示](assets/20261204110001-87654321.mp4)\n'
    )
  })
})
