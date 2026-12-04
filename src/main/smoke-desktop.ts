import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { BrowserWindow, screen } from 'electron'
import { decodeDocument, encodeDocument, parseDocument } from './storage/document-format'

export async function desktopSmoke(start: (root: string) => Promise<{
  window: BrowserWindow
  dispose: () => Promise<void>
}>) {
  const root = await mkdtemp(path.join(tmpdir(), 'weiyi-desktop-'))
  let desktop: Awaited<ReturnType<typeof start>> | undefined
  try {
    const first = path.join(root, 'first')
    const next = path.join(root, 'next')
    await Promise.all([mkdir(first), mkdir(next)])
    const missing = path.join(root, '已拔出的磁盘')
    const layoutFile = path.join(root, 'window-state.json')
    await writeFile(path.join(root, 'workspace-settings.json'), JSON.stringify({ active: first, recent: [next, missing] }))
    await writeFile(layoutFile, JSON.stringify({ bounds: { x: -50000, y: -50000, width: 950, height: 660 }, maximized: false }))
    desktop = await start(root)
    const { window } = desktop
    const actualBounds = window.getBounds()
    const { workArea } = screen.getDisplayMatching(actualBounds)
    assert.ok(actualBounds.x >= workArea.x && actualBounds.y >= workArea.y, '拔掉显示器后窗口仍应出现在可用屏幕内')
    assert.ok(actualBounds.x + actualBounds.width <= workArea.x + workArea.width)
    assert.ok(actualBounds.y + actualBounds.height <= workArea.y + workArea.height)
    async function execute(code: string): Promise<unknown> {
      try { return await window.webContents.executeJavaScript(code) }
      catch (error) { throw new Error('Renderer script failed: ' + code, { cause: error }) }
    }
    async function waitFor(condition: string) {
      for (let attempt = 0; attempt < 100; attempt++) {
        const ready = await execute(condition).catch(() => false)
        if (ready) return
        await setTimeout(50)
      }
      const status = await execute('document.body.innerText').catch(() => '')
      assert.fail('Renderer condition timed out: ' + condition + ' | ' + status)
    }
    await waitFor('document.body.innerText.includes("新建笔记本")')
    const titlebar = 'document.querySelector(".desktop-titlebar")'
    const directory = 'document.querySelector("#note-directory-panel")'
    const information = 'document.querySelector("#note-information-panel")'
    const directoryToggle = titlebar + '.querySelector("[aria-label=笔记目录]")'
    const informationToggle = titlebar + '.querySelector("[aria-label=笔记辅助栏]")'
    await waitFor(titlebar + '.querySelector("[aria-label=工作区]")?.title === ' + JSON.stringify(first))
    await execute(directoryToggle + '.click()')
    await waitFor(directory + '.style.display === "none" && ' + information + '.style.display !== "none"')
    await execute(informationToggle + '.click()')
    await waitFor(information + '.style.display === "none"')
    await execute(directoryToggle + '.click()')
    await waitFor(directory + '.style.display !== "none" && ' + information + '.style.display === "none"')
    await execute(informationToggle + '.click()')
    await waitFor(information + '.style.display !== "none"')
    const targetId = await execute(`(async () => {
      const api = window.electronAPI
      const folder = await api.invoke('folder:create', { parent: '', name: '预览测试' })
      if (!folder.ok) throw Error(folder.error.message)
      const created = await api.invoke('doc:create', { title: '测试预览', folder: '预览测试' })
      if (!created.ok) throw Error(created.error.message)
      const note = created.data
      const saved = await api.invoke('doc:save', { id: note.id, content: note.content + '# 只读正文\\n', revision: note.revision })
      if (!saved.ok) throw Error(saved.error.message)
      const other = await api.invoke('folder:create', { parent: '', name: '另一个笔记本' })
      if (!other.ok) throw Error(other.error.message)
      const duplicate = await api.invoke('doc:create', { title: '测试预览', folder: '另一个笔记本' })
      if (!duplicate.ok) throw Error(duplicate.error.message)
      const source = await api.invoke('doc:create', { title: '预览入口', folder: '另一个笔记本' })
      if (!source.ok) throw Error(source.error.message)
      const sourceSaved = await api.invoke('doc:save', {
        id: source.data.id, revision: source.data.revision,
        content: source.data.content + '编辑器就绪检查\\n'
      })
      if (!sourceSaved.ok) throw Error(sourceSaved.error.message)
      const fixture = await api.invoke('doc:create', { title: '待办恢复回归' })
      if (!fixture.ok) throw Error(fixture.error.message)
      const date = new Date()
      const ymd = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(value => String(value).padStart(2, '0')).join('-')
      const scheduled = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 14).getTime()
      const old = await api.invoke('doc:save', {
        id: fixture.data.id, revision: fixture.data.revision,
        content: fixture.data.content + '- [ ] 恢复排期测试 @due(' + ymd + ') @schedule(' + scheduled +
          ',' + (scheduled + 3600000) + ')\\n- [ ] 应恢复的旧任务 @due(' + ymd + ')\\n'
      })
      if (!old.ok) throw Error(old.error.message)
      const latest = await api.invoke('doc:save', {
        id: old.data.id, revision: old.data.revision,
        content: old.data.content.replace('- [ ] 恢复排期测试', '- [x] 恢复排期测试')
          .replace(/ @schedule\\(\\d+,\\d+\\)/, '')
          .replace(/- \\[ \\] 应恢复的旧任务[^\\n]*\\n/, '- [ ] 恢复后应移除的新任务 @due(' + ymd + ')\\n')
      })
      if (!latest.ok) throw Error(latest.error.message)
      const prior = await api.invoke('history:list', { id: old.data.id })
      if (!prior.ok) throw Error(prior.error.message)
      for (const entry of prior.data) {
        const version = await api.invoke('history:read', { id: old.data.id, key: entry.key })
        if (version.ok && version.data.includes('应恢复的旧任务')) return [note.id, source.data.id, entry.key, scheduled]
      }
      throw Error('缺少历史版本测试数据')
    })()`)
    assert.ok(Array.isArray(targetId) && targetId.length === 4)
    const [previewId, sourceId, historyKey, scheduled] = targetId as [string, string, string, number]
    window.webContents.reload()
    const sourceButton = 'Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === "预览入口")'
    await waitFor('Boolean(' + sourceButton + ')')
    await execute(sourceButton + '.click()')
    await waitFor('document.querySelector(".tiptap")?.textContent.includes("编辑器就绪检查")')
    const markdownArea = 'document.querySelector(".tiptap")'
    assert.equal(await execute(markdownArea + '.editor.can().undo()'), false, '读取笔记正文不应写入撤销记录')
    await execute(markdownArea + '.editor.chain().focus("end").insertContent("撤销测试文本").run()')
    assert.equal(await execute(markdownArea + '.editor.commands.undo()'), true)
    await waitFor(markdownArea + '.textContent.trim() === "编辑器就绪检查"')
    assert.equal(await execute(markdownArea + '.editor.commands.undo()'), false, '撤销不能跨过载入正文')
    assert.equal(await execute(markdownArea + '.editor.commands.redo()'), true)
    await waitFor(markdownArea + '.textContent.includes("撤销测试文本")')
    assert.equal(await execute(markdownArea + '.editor.commands.undo()'), true)
    const tableButton = (label: string) => 'Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === ' + JSON.stringify(label) + ')'
    const slashMenu = 'document.querySelector("[data-suggestion=slash]")'
    async function slash(query: string) {
      await execute(`(() => {
        const editor = document.querySelector(".tiptap").editor
        editor.chain().focus('end').insertContent({ type: 'paragraph' }).insertContent('/' + ${JSON.stringify(query)}).run()
      })()`)
      await waitFor('Boolean(' + slashMenu + ')')
    }
    async function editorKey(key: string) {
      return execute(`(() => {
        const view = document.querySelector(".tiptap").editor.view
        return view.someProp('handleKeyDown', handler => handler(view, new KeyboardEvent('keydown', { key: ${JSON.stringify(key)} })))
      })()`)
    }
    const picker = 'document.querySelector("dialog.table-picker[open]")'
    const tableRows = (count: number) => markdownArea + '.querySelectorAll("table tr").length === ' + count
    const tableColumns = (count: number) => markdownArea + '.querySelectorAll("table th").length === ' + count
    async function openTablePicker() {
      await slash('table')
      await waitFor(slashMenu + '.innerText.includes("插入表格")')
      assert.ok(await editorKey('Enter'))
      await waitFor('Boolean(' + picker + ') && !' + slashMenu)
    }
    async function tableTool(label: string) {
      const selector = 'document.querySelector(' + JSON.stringify('.table-edge-control[aria-label="' + label + '"]') + ')'
      await waitFor('Boolean(' + selector + ')')
      await execute(selector + '.click()')
    }
    await openTablePicker()
    await execute(picker + '.dispatchEvent(new Event("cancel", { cancelable: true }))')
    await waitFor('!' + picker + ' && ' + tableRows(0))
    await openTablePicker()
    await execute(picker + '.querySelector("[data-row=\\"5\\"][data-col=\\"4\\"]").dispatchEvent(new PointerEvent("pointerenter"))')
    await waitFor(picker + '.querySelectorAll(".is-highlighted").length === 20')
    await execute(picker + '.querySelector("[data-row=\\"5\\"][data-col=\\"4\\"]").click()')
    await waitFor(tableRows(5) + ' && ' + tableColumns(4))
    await tableTool('表格底部加行')
    await waitFor(tableRows(6))
    await tableTool('表格右侧加列')
    await waitFor(tableColumns(5))
    await tableTool('行操作')
    await execute(tableButton('上方加行') + '.click()')
    await waitFor(tableRows(7))
    await tableTool('行操作')
    await execute(tableButton('删行') + '.click()')
    await waitFor(tableRows(6))
    await tableTool('列操作')
    await execute(tableButton('左侧加列') + '.click()')
    await waitFor(tableColumns(6))
    await tableTool('列操作')
    await execute(tableButton('居中') + '.click()')
    await waitFor('Boolean(' + markdownArea + '.querySelector("table th[style*=center]"))')
    await execute(markdownArea + '.editor.commands.insertContent("可视化编辑保留")')
    await execute('document.querySelector("summary[aria-label=笔记操作]").click()')
    await execute(tableButton('立即保存') + '.click()')
    await waitFor(`window.electronAPI.invoke('doc:read', { id: ${JSON.stringify(sourceId)} }).then(reply =>
      reply.ok && reply.data.content.includes('可视化编辑保留') && reply.data.content.includes(':---:'))`)
    await tableTool('列操作')
    await execute(tableButton('删列') + '.click()')
    await waitFor(tableColumns(5))
    await tableTool('列操作')
    await execute(tableButton('删除表格') + '.click()')
    await waitFor(tableRows(0))

    await openTablePicker()
    await execute(`(() => {
      const form = ${picker}
      for (const [label, value] of [['表格行数', '9'], ['表格列数', '2']]) {
        const input = form.querySelector('[aria-label="' + label + '"]')
        input.value = value
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
      form.querySelector('button[type=submit]').click()
    })()`)
    await waitFor(tableRows(9) + ' && ' + tableColumns(2))
    await tableTool('列操作')
    await execute(tableButton('删除表格') + '.click()')
    await waitFor(tableRows(0))
    assert.ok(await execute(`(() => {
      const data = new DataTransfer()
      data.setData('text/plain', '| 名称 | 结果 |\\n| --- | ---: |\\n| **示例** | A\\\\|B |')
      document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
      return Boolean(document.querySelector('.tiptap table'))
    })()`))
    await waitFor(markdownArea + '.querySelector("tbody td:nth-child(2)").textContent === "A|B"')
    await execute(`(() => {
      const editor = document.querySelector('.tiptap').editor
      editor.commands.setContent({ type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'mathInline', attrs: { formula: 'x^2' } }] },
        { type: 'codeBlock', attrs: { language: 'javascript' }, content: [{ type: 'text', text: 'const a = ((value' }] }
      ] })
    })()`)
    await waitFor('Boolean(document.querySelector(".tiptap .katex")) && Boolean(document.querySelector(".tiptap .hljs-keyword"))')
    assert.equal(await execute('Boolean(document.querySelector("[data-suggestion]"))'), false)
    await execute(markdownArea + '.editor.commands.clearContent()')
    await slash('latex')
    await waitFor(slashMenu + '.innerText.includes("LaTeX 行内公式")')
    assert.ok(await editorKey('ArrowDown'))
    assert.ok(await editorKey('Enter'))
    await waitFor('Boolean(document.querySelector("dialog[open] textarea"))')
    const formulaField = 'document.querySelector("dialog[open] textarea")'
    async function setFormula(value: string) {
      await execute(`(() => {
        const input = ${formulaField}
        input.value = ${JSON.stringify(value)}
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
    }
    await setFormula('\\notACommand')
    await waitFor('Boolean(document.querySelector("dialog[open] [role=alert]"))')
    await setFormula('\\frac{a}{b}')
    await waitFor('Boolean(document.querySelector("dialog[open] .katex"))')
    await execute('document.querySelector("dialog[open] button[type=submit]").click()')
    await waitFor('Boolean(document.querySelector(".tiptap .markdown-math-inline .katex"))')
    await execute('document.querySelector(".tiptap .markdown-math-inline").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))')
    await waitFor(formulaField + '?.value === ' + JSON.stringify('\\frac{a}{b}'))
    await setFormula('x^2')
    await waitFor('!document.querySelector("dialog[open] button[type=submit]")?.disabled')
    await execute('document.querySelector("dialog[open] button[type=submit]").click()')
    await waitFor('document.querySelector(".tiptap .markdown-math-inline")?.title === "x^2"')
    await slash('math')
    assert.ok(await editorKey('Enter'))
    await waitFor('Boolean(document.querySelector("dialog[open] textarea"))')
    await setFormula('\\sum_{n=1}^N n')
    await waitFor('Boolean(document.querySelector("dialog[open] .katex"))')
    await execute('document.querySelector("dialog[open] button[type=submit]").click()')
    await waitFor('Boolean(document.querySelector(".tiptap .markdown-math-block .katex"))')
    await slash('heading')
    assert.ok(await editorKey('Escape'))
    await waitFor('!' + slashMenu)
    await execute(markdownArea + '.editor.commands.clearContent()')
    await waitFor('document.querySelector(".tiptap")?.getAttribute("contenteditable") === "true"')
    await slash('link')
    assert.ok(await editorKey('Enter'))
    const candidates = 'Array.from(document.querySelectorAll("[data-suggestion=wiki] li button"))'
    await waitFor(candidates + '.filter(b => b.textContent.includes("测试预览")).length === 2')
    assert.equal(await execute(candidates + '.some(b => b.textContent.includes("预览入口"))'), false)
    await execute('document.querySelector(".tiptap").editor.commands.insertContent("预览测试/测试预览")')
    await waitFor(candidates + '.length === 1 && ' + candidates + '[0].textContent.includes("notebooks/预览测试/测试预览.md")')
    assert.ok(await execute(`(() => {
      const view = document.querySelector(".tiptap").editor.view
      return view.someProp('handleKeyDown', handler => handler(view, new KeyboardEvent('keydown', { key: 'Enter' })))
    })()`))
    const linkButton = 'Array.from(document.querySelectorAll(".tiptap button")).find(b => b.textContent.includes("测试预览"))'
    await waitFor('Boolean(' + linkButton + ')')
    await execute('document.querySelector(".tiptap").editor.chain().focus("end").insertContent("切换前的草稿").run()')
    await execute(linkButton + '.click()')
    await waitFor('Boolean(document.querySelector(".tiptap h1")?.textContent.includes("只读正文"))')
    assert.equal(await execute(markdownArea + '.editor.commands.undo()'), false, '撤销不能切回上一篇笔记')
    const sourceTab = 'Array.from(document.querySelectorAll("[role=tab]")).find(b => b.textContent.trim() === "预览入口")'
    const targetTab = 'Array.from(document.querySelectorAll("[role=tab]")).find(b => b.textContent.trim() === "测试预览")'
    assert.ok(await execute('Boolean(' + sourceTab + ') && Boolean(' + targetTab + ')'))
    assert.equal(BrowserWindow.getAllWindows().filter(item => item.getParentWindow() === window).length, 0)
    await execute(sourceTab + '.click()')
    await waitFor('Boolean(' + linkButton + ')')
    await execute(linkButton + '.dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }))')
    let preview: BrowserWindow | undefined
    for (let attempt = 0; attempt < 100 && !preview; attempt++) {
      preview = BrowserWindow.getAllWindows().find(item => item.getParentWindow() === window)
      if (!preview) await setTimeout(50)
    }
    assert.ok(preview)
    assert.ok(await execute('Boolean(' + linkButton + ')'), '原笔记应留在主窗口')
    let previewReady = false
    for (let attempt = 0; attempt < 100 && !previewReady; attempt++) {
      previewReady = await preview.webContents.executeJavaScript(
        'Boolean(document.querySelector("button")?.textContent.includes("在主窗口打开") && document.querySelector(".tiptap h1")?.textContent.includes("只读正文"))'
      )
      if (!previewReady) await setTimeout(50)
    }
    assert.ok(previewReady, '预览应渲染 Markdown 标题')
    assert.equal(await preview.webContents.executeJavaScript(
      'document.querySelector(".tiptap").getAttribute("contenteditable")'), 'false')
    assert.equal(await preview.webContents.executeJavaScript(
      'window.electronAPI.invoke("trash:list", undefined).then(reply => reply.error?.code)'), 'FORBIDDEN')
    await preview.webContents.executeJavaScript('document.body.dataset.reuseMarker = "preview"')
    assert.ok(await execute(`window.electronAPI.invoke('doc:preview', { id: ${JSON.stringify(previewId)} }).then(reply => reply.ok)`))
    assert.equal(await preview.webContents.executeJavaScript('document.body.dataset.reuseMarker'), 'preview')
    assert.equal(BrowserWindow.getAllWindows().filter(item => item.getParentWindow() === window).length, 1)
    await waitFor('document.querySelector(".tiptap")?.getAttribute("contenteditable") === "true"')
    await execute('document.querySelector(".tiptap").editor.commands.insertContent("((只读正文")')
    const blockCandidate = 'document.querySelector("[data-suggestion=block] li button")'
    await waitFor('Boolean(' + blockCandidate + '?.textContent.includes("只读正文"))')
    await execute(blockCandidate + '.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))')
    await waitFor('Boolean(document.querySelector(".tiptap button[title^=来自块]"))')
    await execute('document.querySelector(".tiptap button[title^=来自块]").click()')
    await waitFor('Boolean(document.querySelector(".tiptap [data-block-id].weiyi-block-focus"))')
    assert.equal(await execute('document.querySelectorAll("[role=tab][aria-selected=true]").length'), 1)
    assert.equal(await execute('Array.from(document.querySelectorAll("[role=tab]")).filter(b => b.textContent.trim() === "测试预览").length'), 1)
    await execute(sourceTab + '.click()')
    await waitFor('Boolean(document.querySelector(".tiptap button[title^=来自块]"))')
    await execute('document.querySelector(".tiptap button[title^=来自块]").dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }))')
    let highlighted = false
    for (let attempt = 0; attempt < 100 && !highlighted; attempt++) {
      highlighted = await preview.webContents.executeJavaScript(
        'Boolean(document.querySelector("[data-block-id].bg-yellow-100"))'
      ).catch(() => false)
      if (!highlighted) await setTimeout(50)
    }
    assert.ok(highlighted, '块引用预览应定位并高亮目标块')
    await preview.webContents.executeJavaScript('document.querySelector("button").click()')
    await waitFor('Boolean(document.querySelector(".tiptap h1")?.textContent.includes("只读正文"))')
    const button = (text: string) => 'Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === ' + JSON.stringify(text) + ')'
    await execute('document.querySelector("summary[aria-label=笔记操作]").click()')
    await execute(button('置顶') + '.click()')
    await waitFor('Boolean(document.querySelector("[aria-label=置顶笔记]"))')
    await execute(button('今日') + '.click()')
    await waitFor('Boolean(document.querySelector("h1")?.textContent.includes("今日"))')
    await execute('window.dispatchEvent(new KeyboardEvent("keydown", { key: "N", ctrlKey: true, shiftKey: true, bubbles: true }))')
    await waitFor('Boolean(document.querySelector("[aria-label=收集内容]"))')
    await execute(`(() => {
      const input = document.querySelector('[aria-label=收集内容]')
      input.value = '从快捷键收集'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await execute(button('存入收集箱') + '.click()')
    await waitFor('document.body.innerText.includes("从快捷键收集") && !document.querySelector("[aria-label=收集内容]")')
    assert.ok(await execute(`(async () => {
      const api = window.electronAPI
      const result = await api.invoke('organizer:change', {
        type: 'save-collection', value: { name: '预览清单', kind: 'notes', folder: 'notebooks/预览测试',
          tag: '', text: '', status: 'all', when: 'any' }
      })
      if (!result.ok) throw Error(result.error.message)
      // Trigger a normal UI refresh of the shared organizer state.
      return result.data.collections[0].id
    })()`))
    const addList = button('新建清单')
    await execute(addList + '.click()')
    await execute(`(() => {
      const input = Array.from(document.querySelectorAll('form label')).find(label => label.textContent.includes('名称')).querySelector('input')
      input.value = '界面清单'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await execute(button('保存清单') + '.click()')
    await waitFor('Boolean(Array.from(document.querySelectorAll("option")).find(o => o.textContent.trim() === "预览清单"))')
    await execute(button('笔记') + '.click()')
    await waitFor('Boolean(document.querySelector(".tiptap h1")?.textContent.includes("只读正文"))')
    await slash('预览清单')
    assert.ok(await editorKey('Enter'))
    await waitFor('Boolean(document.querySelector(".tiptap section")?.textContent.includes("测试预览"))')
    await execute(button('待办恢复回归') + '.click()')
    await waitFor('Boolean(document.querySelector(".tiptap")?.textContent.includes("恢复后应移除的新任务"))')
    await execute('document.querySelector("summary[aria-label=笔记操作]").click()')
    await execute(button('版本历史') + '.click()')
    await waitFor('Array.from(document.querySelectorAll("[aria-label=选择版本] option")).some(option => option.value === ' + JSON.stringify(historyKey) + ')')
    await execute(`(() => {
      const select = document.querySelector('[aria-label=选择版本]')
      select.value = ${JSON.stringify(historyKey)}
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await waitFor('Boolean(' + button('恢复此版本') + ')')
    await execute(button('恢复此版本') + '.click()')
    await execute(button('确认恢复，保留当前版本') + '.click()')
    await waitFor('Boolean(document.querySelector(".tiptap")?.textContent.includes("应恢复的旧任务"))')
    await waitFor('document.querySelector("[aria-label=选择版本]")?.value === ""')
    const tasks = await execute('window.electronAPI.invoke("todo:list", {}).then(reply => reply.data)')
    assert.ok(Array.isArray(tasks) && tasks.some(item => item.content === '恢复排期测试' &&
      item.status === 'todo' && item.scheduledStart === scheduled))
    assert.ok(!tasks.some(item => item.content === '恢复后应移除的新任务'))
    await execute(button('今日') + '.click()')
    await waitFor('document.body.innerText.includes("应恢复的旧任务") && !document.body.innerText.includes("恢复后应移除的新任务")')
    assert.equal(await execute('document.querySelector("input[aria-label=恢复排期测试]").checked'), false)
    await execute(button('待办') + '.click()')
    await waitFor('document.body.innerText.includes("应恢复的旧任务") && !document.body.innerText.includes("恢复后应移除的新任务")')
    await execute(`(() => {
      const form = document.querySelector('[aria-label=添加待办]')
      const text = form.querySelector('input[placeholder="要做什么？"]')
      text.value = '三十七分钟任务'
      text.dispatchEvent(new Event('input', { bubbles: true }))
      form.querySelector('input[type=checkbox]').click()
    })()`)
    await waitFor('document.querySelectorAll("[aria-label=添加待办] input[type=datetime-local]").length === 2')
    await execute(`(() => {
      const form = document.querySelector('[aria-label=添加待办]')
      const date = form.querySelector('input[type=date]').value
      const times = Array.from(form.querySelectorAll('input[type=datetime-local]'))
      for (let index = 0; index < times.length; index++) {
        times[index].value = date + (index === 0 ? 'T18:10' : 'T18:47')
        times[index].dispatchEvent(new Event('input', { bubbles: true }))
      }
      form.requestSubmit()
    })()`)
    await waitFor('Boolean(document.querySelector("[data-task-title=三十七分钟任务]"))')
    const until = await execute('window.electronAPI.invoke("todo:list", {}).then(reply => reply.data.find(task => task.content === "三十七分钟任务"))')
    assert.ok(until && typeof until === 'object' && 'scheduledStart' in until && 'scheduledEnd' in until &&
      typeof until.scheduledStart === 'number' && typeof until.scheduledEnd === 'number' &&
      until.scheduledEnd - until.scheduledStart === 37 * 60000)
    await execute(button('日历') + '.click()')
    await waitFor('Boolean(Array.from(document.querySelectorAll(".fc-event")).find(element => element.textContent.includes("恢复排期测试")))')
    const scheduledEvent = 'Array.from(document.querySelectorAll(".fc-event")).find(element => element.textContent.includes("三十七分钟任务"))'
    await waitFor('Boolean(' + scheduledEvent + ')')
    await execute(scheduledEvent + '.click()')
    await waitFor('Boolean(document.querySelector("[aria-label=待办排期]"))')
    await execute(button('清除排期') + '.click()')
    await waitFor('!(' + scheduledEvent + ') && Boolean(document.querySelector("[data-task-title=三十七分钟任务]"))')
    await execute(button('笔记') + '.click()')
    await waitFor('Boolean(' + button('测试预览') + ')')
    await execute(button('测试预览') + '.click()')
    await waitFor('Boolean(document.querySelector(".tiptap h1")?.textContent.includes("只读正文"))')
    const workspaceButton = titlebar + '.querySelector("[aria-label=工作区]")'
    await execute(workspaceButton + '.click()')
    const recentPath = (root: string) => '(Array.from(document.querySelectorAll(".workspace-recent-entry")).find(b => b.getAttribute("aria-label") === ' + JSON.stringify(root) + '))'
    await waitFor('Boolean(' + recentPath(missing) + ')')
    await waitFor('(() => { const picker = document.querySelector(".workspace-picker"); return picker.scrollWidth === picker.clientWidth })()')
    await execute(recentPath(missing) + '.click()')
    await waitFor('document.body.innerText.includes("文件夹已不存在")')
    assert.equal(await execute(workspaceButton + '.title'), first)
    const recentButton = recentPath(next)
    await waitFor('Boolean(' + recentButton + ')')
    await execute('document.querySelector(".tiptap").editor.commands.insertContent("保存后切换")')
    await execute(recentButton + '.click()')
    await waitFor('document.body.innerText.includes("新建笔记本") && !document.body.innerText.includes("只读正文") && !document.body.innerText.includes("正在保存并切换")')
    assert.ok(preview.isDestroyed())
    const active = await execute('window.electronAPI.invoke("workspace:init", undefined).then(reply => reply.data.root)')
    assert.equal(active, next)
    const read = async (id: string) => decodeDocument(parseDocument(
      await readFile(path.join(first, 'data', 'weiyi-store', 'docs', id + '.json'), 'utf8'), id))
    const sourceMarkdown = await read(sourceId)
    assert.ok(sourceMarkdown.includes('[[' + previewId + '|测试预览]]'))
    assert.match(sourceMarkdown, /切换前的草稿/)
    assert.match(await read(previewId), /保存后切换/)
    const exitNoteId = await execute(`window.electronAPI.invoke('doc:create', { title: '退出保存回归' }).then(reply => {
      if (!reply.ok) throw Error(reply.error.message)
      return reply.data.id
    })`)
    assert.equal(typeof exitNoteId, 'string')
    // Reinitialize the UI tree so the test can open the new note through the normal sidebar.
    window.webContents.reload()
    await waitFor('Boolean(' + button('退出保存回归') + ')')
    await execute(button('退出保存回归') + '.click()')
    await waitFor('document.querySelector(".tiptap")?.getAttribute("contenteditable") === "true"')
    const filename = path.join(next, 'data', 'weiyi-store', 'docs', exitNoteId + '.json')
    const original = decodeDocument(parseDocument(await readFile(filename, 'utf8'), exitNoteId as string))
    await execute('document.querySelector(".tiptap").editor.commands.insertContent("不应覆盖冲突的草稿")')
    await writeFile(filename, JSON.stringify(encodeDocument(exitNoteId as string, original + '\n磁盘上的外部版本\n')))
    window.close()
    await waitFor('document.body.innerText.includes("磁盘文件已在外部更新") && document.querySelector(".tiptap")?.getAttribute("contenteditable") === "true"')
    assert.equal(window.isDestroyed(), false, '保存冲突应当阻止关闭窗口')
    const conflicting = decodeDocument(parseDocument(await readFile(filename, 'utf8'), exitNoteId as string))
    assert.match(conflicting, /磁盘上的外部版本/)
    assert.doesNotMatch(conflicting, /不应覆盖冲突的草稿/)
    await execute(button('重新加载') + '.click()')
    await waitFor('Boolean(document.querySelector(".tiptap")?.textContent.includes("磁盘上的外部版本")) && document.querySelector(".tiptap")?.getAttribute("contenteditable") === "true"')
    await execute('document.querySelector(".tiptap").editor.chain().focus("end").insertContent("立即关窗的草稿").run()')
    const closingBounds = window.getNormalBounds()
    const closed = once(window, 'closed', { signal: AbortSignal.timeout(8000) })
    window.close()
    await closed
    await desktop.dispose()
    desktop = undefined
    const exitContent = decodeDocument(parseDocument(await readFile(filename, 'utf8'), exitNoteId as string))
    assert.match(exitContent, /立即关窗的草稿/)
    assert.deepEqual(JSON.parse(await readFile(layoutFile, 'utf8')).bounds, closingBounds)
    console.log('桌面界面、只读预览、工作区切换及关闭前保存检查通过')
  } finally {
    await desktop?.dispose()
    await rm(root, { recursive: true, force: true })
  }
}
