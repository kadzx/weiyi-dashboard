import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { BrowserWindow } from 'electron'
import { decodeDocument, parseDocument } from './storage/document-format'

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
    await writeFile(path.join(root, 'workspace-settings.json'), JSON.stringify({ active: first, recent: [next] }))
    desktop = await start(root)
    const { window } = desktop
    const execute = (code: string): Promise<unknown> => window.webContents.executeJavaScript(code)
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
    await waitFor('Boolean(document.querySelector(".tiptap"))')
    const toolbar = 'Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === "引用笔记")'
    await waitFor('document.querySelector(".tiptap")?.getAttribute("contenteditable") === "true"')
    await execute(toolbar + '.click()')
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
    await execute(`(() => {
      const select = document.querySelector('[aria-label="插入智能清单"]')
      select.value = Array.from(select.options).find(option => option.textContent === '预览清单').value
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await waitFor('Boolean(document.querySelector(".tiptap section")?.textContent.includes("测试预览"))')
    await execute(button('待办恢复回归') + '.click()')
    await waitFor('Boolean(document.querySelector(".tiptap")?.textContent.includes("恢复后应移除的新任务"))')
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
    await execute(button('工作区') + '.click()')
    const recentButton = 'Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === ' + JSON.stringify(next) + ')'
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
    console.log('桌面界面、只读预览及工作区切换检查通过')
  } finally {
    await desktop?.dispose()
    await rm(root, { recursive: true, force: true })
  }
}
