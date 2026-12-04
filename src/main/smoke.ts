import assert from 'node:assert/strict'
import { mkdir, mkdtemp, open, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { BrowserWindow } from 'electron'
import { registerIpc } from './ipc/handlers'
import { services } from './services/handlers'
import { Workspace } from './services/workspace'
import { WorkspaceSession } from './services/workspace-session'
import { Organizer } from './services/organizer'
import { backupWorkspace, restoreBackup } from './storage/workspace-bundle'
import { decodeDocument, encodeDocument, parseDocument } from './storage/document-format'

async function runOrganizerChecks(workspace: Workspace) {
  const organizer = new Organizer(workspace)
  const target = await workspace.create({ title: '清单目标' })
  const source = await workspace.create({ title: '提及来源' })
  await workspace.save(source.id, source.content + '正文里提到清单目标。\n\n`清单目标`\n', source.revision)
  const mentions = await organizer.mentions(target.id)
  assert.equal(mentions.length, 1)
  await organizer.convertMention({ targetId: target.id, sourceId: source.id, line: mentions[0].line, revision: mentions[0].revision })
  assert.equal((await organizer.mentions(target.id)).length, 0)
  assert.equal(organizer.graph(target.id).incoming[0].docId, source.id)
  assert.equal(organizer.graph(source.id).outgoing[0].docId, target.id)
  const [candidate] = await workspace.blockCandidates('提到')
  const block = await workspace.bindReference(candidate.docId, candidate.line, candidate.revision)
  await organizer.change({ type: 'favorite', docId: source.id, blockId: block.id, enabled: true })
  await organizer.change({ type: 'pin', docId: target.id, enabled: true })
  await workspace.rename(target.id, '目标已改名')
  await workspace.createFolder('', '收集测试')
  await workspace.moveNote(target.id, '收集测试')
  assert.deepEqual((await organizer.read()).pinned, [target.id])
  assert.equal((await organizer.read()).favorites[0].blockId, block.id)
  await organizer.change({ type: 'capture', text: '收集任务\n补充内容' })
  const item = (await organizer.read()).inbox[0]
  const archive = { id: item.id, folder: '收集测试', task: true, due: '2026-12-04' as const }
  const first = await organizer.archive(archive)
  assert.equal((await organizer.archive(archive)).id, first.id)
  assert.equal(workspace.db.tasks('2026-12-04').filter(task => task.docId === first.id).length, 1)
  const data = await organizer.change({ type: 'save-collection', value: {
    name: '本周工作', kind: 'tasks', folder: 'notebooks/收集测试', tag: '', text: '收集任务', status: 'todo', when: 'week'
  } })
  const listId = data.collections.at(-1)!.id
  await workspace.moveFolder('收集测试', '', '收集已改名')
  assert.equal((await organizer.rows(listId, '2026-12-04'))[0].docId, first.id)
  const project = { docId: target.id, status: 'todo' as const, priority: 'high' as const, due: '2026-12-09' }
  await organizer.change({ type: 'save-project', value: project })
  await organizer.change({ type: 'save-project', value: { ...project, status: 'doing' } })
  assert.equal((await organizer.read()).projects[0].status, 'doing')
}

async function runTaskTimingChecks(workspace: Workspace) {
  const baseline = (await workspace.check()).issues
  const start = new Date(2026, 11, 4, 14).getTime()
  const schedule = { startTime: start, endTime: start + 37 * 60000 }
  const first = await workspace.createTask({
    title: '工作日重复测试', date: '2026-12-04', schedule, repeat: 'weekdays', remindBeforeMin: 15
  })
  assert.equal(first.seriesId, first.id)
  assert.deepEqual(workspace.taskReminders(start - 16 * 60000, start - 15 * 60000).map(task => task.id), [first.id])
  assert.equal(workspace.taskReminders(start - 15 * 60000, start).length, 0)
  await workspace.maintainRecurringTasks('2026-12-04')
  assert.equal(workspace.db.tasks().filter(task => task.seriesId === first.id).length, 1)
  await workspace.maintainRecurringTasks('2026-12-05')
  await workspace.maintainRecurringTasks('2026-12-05')
  const matching = () => workspace.db.tasks().filter(task => task.seriesId === first.id)
  assert.equal(matching().length, 2)
  const next = matching().find(task => task.id !== first.id)!
  assert.equal(next.dueDate, '2026-12-07')
  assert.equal(next.scheduledStart, new Date(2026, 11, 7, 14).getTime())
  assert.equal(next.scheduledEnd! - next.scheduledStart!, 37 * 60000)
  const paused = await workspace.updateTaskOptions({ id: next.id, repeat: null, remindBeforeMin: 30 })
  assert.equal(paused.scheduledStart, next.scheduledStart)
  assert.equal(paused.remindBeforeMin, 30)
  assert.equal(paused.seriesId, first.id)
  await workspace.maintainRecurringTasks('2026-12-15')
  assert.equal(matching().length, 2)
  assert.equal((await workspace.updateTask(next.id, { clearSchedule: true })).remindBeforeMin, null)
  await assert.rejects(workspace.createTask({
    date: '2026-12-04', title: '无开始时间', remindBeforeMin: 0
  }), { code: 'INVALID_INPUT' })
  assert.deepEqual((await workspace.check()).issues, baseline)
}

async function runSnapshotRetentionChecks(workspace: Workspace) {
  const original = await workspace.create({ title: '版本数量回归' })
  let current = original
  let expiredKey: string | undefined
  for (let version = 1; version <= 8; version++) {
    current = await workspace.save(current.id, original.content + '\n测试版本 ' + version + '\n', current.revision)
    if (version === 1) expiredKey = (await workspace.history(current.id))[0].key
  }

  const retained = await workspace.history(current.id)
  assert.equal(retained.length, 5)
  const snapshots = await Promise.all(retained.map(item => workspace.readHistory(current.id, item.key)))
  assert.deepEqual(snapshots.map(source => Number(/测试版本 (\d+)/.exec(source)?.[1])), [7, 6, 5, 4, 3])
  assert.ok(expiredKey)
  await assert.rejects(workspace.readHistory(current.id, expiredKey), { code: 'NOT_FOUND' })
  const folder = path.join(workspace.root, 'history', 'snapshots')
  const disk = await readdir(folder)
  assert.equal(disk.filter(name => name.includes('-' + current.id + '-')).length, 5)
  assert.equal(disk.includes(expiredKey), false)
  await workspace.save(current.id, current.content, current.revision)
  assert.deepEqual(await workspace.history(current.id), retained)

  const restored = await workspace.restoreHistory(current.id, retained[4].key, current.revision)
  assert.match(restored.content, /测试版本 3/)
  const afterRestore = await workspace.history(current.id)
  assert.equal(afterRestore.length, 5)
  assert.match(await workspace.readHistory(current.id, afterRestore[0].key), /测试版本 8/)
}

async function seedLegacySnapshots(folder: string, id: string) {
  const names: string[] = []
  const date = new Date('2021-01-03T00:00:00.000Z')
  for (let version = 1; version <= 8; version++) {
    const name = '20210103000000-' + id + '-00000000-0000-4000-8000-00000000000' + version + '.json'
    const file = path.join(folder, name)
    await writeFile(file, JSON.stringify(encodeDocument(id, '旧版本 ' + version + '\n')))
    const time = new Date(date.getTime() + version * 60)
    await utimes(file, time, time)
    names.push(name)
  }
  return names
}

async function runPortabilityChecks(root: string) {
  const outside = await mkdtemp(path.join(tmpdir(), 'weiyi-portability-'))
  try {
    const workspace = await Workspace.open(root, () => {})
    let backup: string
    let markdown: string
    let asset: string
    let docId: string
    try {
      asset = await workspace.run(() => workspace.importBuffer('test.png', new Uint8Array([10, 20, 30])))
      const entry = await workspace.run(() => workspace.create({ title: '附件往返', folder: '归档' }))
      docId = entry.id
      await workspace.run(() => workspace.save(entry.id, entry.content + '![附件](' + asset + ')\n', entry.revision))
      backup = await workspace.run(() => backupWorkspace(root, outside))
      markdown = await workspace.run(() => workspace.exportMarkdownFolder(outside, '归档'))
    } finally { await workspace.close() }

    const restoredRoot = await restoreBackup(backup, outside)
    const restored = await Workspace.open(restoredRoot, () => {})
    try {
      const note = await restored.read(docId)
      assert.match(note.content, /!\[附件\]/)
      assert.ok(restored.db.events(0, 300).length)
      assert.ok((await new Organizer(restored).read()).pinned.length)
      assert.ok((await readFile(path.join(restoredRoot, 'data', asset))).equals(Buffer.from([10, 20, 30])))
    } finally { await restored.close() }

    await writeFile(path.join(backup, 'data', asset), '损坏')
    await assert.rejects(restoreBackup(backup, outside), { code: 'INVALID_DATA' })

    const importRoot = path.join(outside, 'batch')
    const target = await Workspace.open(importRoot, () => {})
    try {
      const result = await target.run(() => target.importMarkdownFolder(markdown, ''))
      assert.ok(result.notes >= 1)
      assert.equal(result.assets, 1)
      const note = await target.read(docId)
      const asset = /!\[附件\]\((assets\/[^)]+)\)/.exec(note.content)?.[1]
      assert.ok(asset)
      assert.ok((await readFile(path.join(importRoot, 'data', asset))).equals(Buffer.from([10, 20, 30])))
      assert.equal((await target.run(() => target.check())).issues.length, 0)
      await assert.rejects(target.run(() => target.importMarkdownFolder(markdown, '')), { code: 'CONFLICT' })
    } finally { await target.close() }

    await writeFile(path.join(importRoot, 'history', 'pending-operation.json'), JSON.stringify({ operation: '测试中断导入' }))
    const recovered = await Workspace.open(importRoot, () => {})
    try {
      assert.equal((await recovered.check()).recovered, '测试中断导入')
      assert.equal((await recovered.reindex()).issues.length, 0)
      assert.equal((await recovered.read(docId)).id, docId)
    } finally { await recovered.close() }
  } finally { await rm(outside, { recursive: true, force: true }) }
}

export async function backendSmoke() {
  const root = await mkdtemp(path.join(tmpdir(), 'weiyi-backend-'))
  let workspace: Workspace | undefined
  let window: BrowserWindow | undefined
  let unregister: (() => void) | undefined
  try {
    let changed = ''
    const oldFile = path.join(root, 'data', 'notebooks', '旧笔记本', '旧笔记.md')
    await mkdir(path.dirname(oldFile), { recursive: true })
    const legacyId = '20261204120000-abcdef1'
    const oldSource = '---\r\nid: ' + legacyId + '\r\n---\r\n# 旧笔记\r\n\r\n```txt\r\n保留 \t\r\n```\r\n'
    await writeFile(oldFile, oldSource)
    const db = workspace = await Workspace.open(root, relative => { changed = relative })
    assert.equal((await db.read(legacyId)).content, oldSource)
    assert.equal(await readFile(oldFile, 'utf8'), oldSource)
    if (process.platform === 'win32') {
      await assert.rejects(Workspace.open(root, () => {}), { code: 'WORKSPACE_LOCKED' })
    }
    const portable = path.join(root, '可导入.md')
    await writeFile(portable, '# 导入内容\n\n- [ ] 导入任务\n')
    const importedNote = await db.run(() => db.importMarkdown(portable, '旧笔记本'))
    assert.match(importedNote.content, /导入任务/)
    assert.ok(db.db.tasks().some(task => task.docId === importedNote.id))
    assert.equal(await readFile(portable, 'utf8'), '# 导入内容\n\n- [ ] 导入任务\n')
    const exported = path.join(root, '导出副本.md')
    await db.run(() => db.exportMarkdown(importedNote.id, exported))
    assert.equal(await readFile(exported, 'utf8'), importedNote.content)
    await assert.rejects(db.run(() => db.exportMarkdown(importedNote.id, path.join(root, 'oops.json'))), { code: 'INVALID_INPUT' })
    assert.match(db.db.version(), /^3\./)
    const smokeWindow = window = new BrowserWindow({ show: false, webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true
    } })
    unregister = registerIpc(window.webContents, () => services(db, smokeWindow))
    await window.loadFile(path.join(__dirname, '../renderer/index.html'))
    const ipcResult: unknown = await window.webContents.executeJavaScript(
      'window.electronAPI.invoke("workspace:sqlite-version", undefined)')
    assert.deepEqual(ipcResult, { ok: true, data: db.db.version() })
    const invalid: unknown = await window.webContents.executeJavaScript(
      'window.electronAPI.invoke("doc:read", { id: "../bad" }).then(value => value.error.code)')
    assert.equal(invalid, 'INVALID_INPUT')

    await db.run(() => db.createFolder('', '项目'))
    await db.run(() => db.createFolder('项目', '资料'))
    await db.run(() => db.createFolder('', '归档'))
    assert.ok((await db.run(() => db.tree())).folders
      .find(folder => folder.path === 'notebooks')?.folders
      .find(folder => folder.path === 'notebooks/项目')?.folders
      .some(folder => folder.path === 'notebooks/项目/资料'))
    await assert.rejects(db.run(() => db.createFolder('项目/资料', '过深')), { code: 'INVALID_PATH' })
    const first = await db.run(() => db.create({ title: '会议纪要', folder: '项目/资料' }))
    const duplicate = await db.run(() => db.create({ title: '会议纪要', folder: '归档' }))
    assert.notEqual(first.id, duplicate.id)
    const reference = await db.run(() => db.create({ title: '稳定双链' }))
    await db.run(() => db.save(reference.id, reference.content + '[[' + first.id + '|会议纪要]]\n', reference.revision))
    await db.run(() => db.moveFolder('项目', '', '工作'))
    assert.equal((await db.run(() => db.read(first.id))).relPath, 'notebooks/工作/资料/会议纪要.md')
    await assert.rejects(db.run(() => db.moveNote(first.id, '归档')), { code: 'CONFLICT' })
    await db.run(() => db.rename(first.id, '讨论纪要'))
    await db.run(() => db.moveNote(first.id, '归档'))
    assert.equal(db.db.backlinks('doc', first.id)[0].sourceDocId, reference.id)
    await assert.rejects(db.run(() => db.deleteFolder('归档', 1)), { code: 'CONFLICT' })
    await db.run(() => db.deleteFolder('归档', 2))
    assert.throws(() => db.db.document(first.id), { code: 'NOT_FOUND' })
    const [removedFolder] = await db.run(() => db.trash())
    await db.run(() => db.restore(removedFolder.key))
    assert.equal(db.db.backlinks('doc', first.id)[0].sourceDocId, reference.id)
    await db.run(() => db.delete(first.id))
    const [removedNote] = await db.run(() => db.trash())
    await db.run(() => db.restore(removedNote.key))
    assert.equal((await db.run(() => db.read(first.id))).relPath, 'notebooks/归档/讨论纪要.md')

    const target = await db.run(() => db.create({ title: '项目计划' }))
    const daily = await db.run(() => db.create({ title: '今日日记', dailyDate: '2026-12-04' }))
    const saved = await db.run(() => db.save(daily.id,
      daily.content + '- [ ] 测试中文检索\n[[项目计划]]\n', daily.revision))
    assert.equal(db.db.search('中文')[0].id, daily.id)
    assert.equal(db.db.search('中文检')[0].id, daily.id)
    assert.equal(db.db.backlinks('doc', target.id).length, 1)
    await db.run(() => db.rename(target.id, '项目安排'))
    assert.match((await db.read(daily.id)).content, /\[\[项目安排\]\]/)
    const task = db.db.tasks('2026-12-04')[0]
    const filename = path.join(root, 'data', 'weiyi-store', 'docs', saved.id + '.json')
    const source = decodeDocument(parseDocument(await readFile(filename, 'utf8'), saved.id))
    await writeFile(filename, JSON.stringify(encodeDocument(saved.id, source + '外部编辑\n')))
    for (let retry = 0; retry < 40 && changed !== saved.relPath; retry++) await setTimeout(100)
    assert.equal(changed, saved.relPath)
    await assert.rejects(db.run(() => db.save(daily.id, saved.content, saved.revision)), { code: 'CONFLICT' })
    assert.equal(await db.run(() => db.postpone('2026-12-05')), 1)
    assert.equal((await db.run(() => db.updateTask(task.id, { done: true }))).status, 'done')
    await db.run(() => db.updateTask(task.id, { startTime: 100, endTime: 200 }))
    const event = await db.run(() => db.upsertEvent({
      title: '会议', startTime: 100, endTime: 200, isAllDay: false, linkedDocId: null, remindBeforeMin: 0, notes: ''
    }))
    assert.deepEqual(db.eventReminders(99, 101), [event])
    const milestone = await db.run(() => db.upsertMilestone({
      title: '读书', startDate: '2026-12-04', includeStartDay: true, icon: '📚', isPinned: true,
      linkedTag: null, linkedDocId: daily.id, remindMilestones: true
    }))
    assert.equal(db.listMilestones('2026-12-05')[0].days, 2)
    assert.equal(db.timeline(milestone.id)[0].id, daily.id)
    const asset = await db.run(() => db.importBuffer('test.mp4', new Uint8Array([0, 1, 2, 3, 4])))
    const url = db.mediaUrl() + asset.split('/').at(-1)
    const response = await fetch(url, { headers: { Range: 'bytes=1-2' } })
    assert.equal(response.status, 206)
    assert.equal(response.headers.get('content-range'), 'bytes 1-2/5')
    assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer())), [1, 2])
    assert.equal((await fetch(url, { headers: { Range: 'bytes=99-' } })).status, 416)
    assert.equal((await fetch(db.mediaUrl() + '..%2Fsecret.mp4')).status, 404)
    const largeMedia = path.join(root, 'large.mp4')
    const largeFile = await open(largeMedia, 'w')
    const mediaSize = 500 * 1024 * 1024
    try { await largeFile.write(new Uint8Array([42]), 0, 1, mediaSize - 1) }
    finally { await largeFile.close() }
    const imported = await db.run(() => db.importFile(largeMedia))
    const tail = await fetch(db.mediaUrl() + imported.split('/').at(-1), {
      headers: { Range: 'bytes=-1' }
    })
    assert.equal(tail.status, 206)
    assert.equal(tail.headers.get('content-range'), 'bytes ' + (mediaSize - 1) + '-' + (mediaSize - 1) + '/' + mediaSize)
    assert.deepEqual(Array.from(new Uint8Array(await tail.arrayBuffer())), [42])
    const edited = await db.run(() => db.read(target.id))
    const historyBefore = await db.run(() => db.save(target.id, edited.content + '历史正文\n', edited.revision))
    const historyAfter = await db.run(() => db.save(target.id, historyBefore.content + '新版正文\n', historyBefore.revision))
    const historyEntries = await db.run(() => db.history(target.id))
    const prior = (await Promise.all(historyEntries.map(async entry => ({
      entry, content: await db.run(() => db.readHistory(target.id, entry.key))
    })))).find(version => version.content.includes('历史正文'))
    assert.ok(prior)
    const rollback = await db.run(() => db.restoreHistory(target.id, prior.entry.key, historyAfter.revision))
    assert.match(rollback.content, /历史正文/)
    assert.doesNotMatch(rollback.content, /新版正文/)

    const paragraph = await db.run(() => db.create({ title: '块级定位' }))
    await db.run(() => db.save(paragraph.id, paragraph.content + '第一行\n第二行定位文字\n', paragraph.revision))
    const [candidate] = await db.run(() => db.blockCandidates('第二行定位文字'))
    assert.equal(candidate.docId, paragraph.id)
    assert.equal(candidate.persisted, false)
    const persistedBlock = await db.run(() => db.bindReference(candidate.docId, candidate.line, candidate.revision))
    const currentDaily = await db.run(() => db.read(daily.id))
    await db.run(() => db.save(daily.id, currentDaily.content + '((' + persistedBlock.id + '))\n', currentDaily.revision))
    assert.ok(db.db.backlinks('doc', paragraph.id).some(link => link.target === persistedBlock.id))

    await db.run(() => db.saveDailyTemplate('## 日记 {{date}}\n'))
    const templateHeadingId = '20261204123456-hdr0001'
    const templateTaskId = '20261204123456-task001'
    await db.run(() => db.saveDailyTemplate('## 模板标题 ^' + templateHeadingId +
      '\n\n- [ ] 模板待办 ^' + templateTaskId + '\n\n见 ((' + templateHeadingId + '))\n'))
    const templateDayA = await db.run(() => db.create({ title: '2026-12-08', dailyDate: '2026-12-08' }))
    const templateDayB = await db.run(() => db.create({ title: '2026-12-09', dailyDate: '2026-12-09' }))
    const headingA = /^## 模板标题 \^([^\n\r]+)$/m.exec(templateDayA.content)?.[1]
    const headingB = /^## 模板标题 \^([^\n\r]+)$/m.exec(templateDayB.content)?.[1]
    assert.ok(headingA && headingB && headingA !== headingB)
    assert.notEqual(headingA, templateHeadingId)
    assert.match(templateDayB.content, new RegExp('\\(\\(' + headingB + '\\)\\)'))
    const taskA = db.db.tasks('2026-12-08').find(task => task.content === '模板待办')
    const taskB = db.db.tasks('2026-12-09').find(task => task.content === '模板待办')
    assert.ok(taskA && taskB && taskA.id !== taskB.id)
    await db.run(() => db.saveDailyTemplate('## 日记 {{date}}\n'))
    const priorDay = await db.run(() => db.create({ title: '2026-12-06', dailyDate: '2026-12-06' }))
    const priorTask = await db.run(() => db.save(priorDay.id, priorDay.content + '\n- [ ] 带上截止日 @due(2026-12-08)\n', priorDay.revision))
    const carried = await db.run(() => db.carryDaily('2026-12-07'))
    assert.equal(carried.count, 1)
    const dailyNote = await db.run(() => db.read(carried.id))
    assert.match(dailyNote.content, /日记 2026-12-07/)
    assert.match(dailyNote.content, /@due\(2026-12-08\)/)
    assert.equal((await db.run(() => db.carryDaily('2026-12-07'))).count, 0)
    assert.ok(db.db.tasks().some(task => task.docId === priorTask.id && task.status === 'todo'))

    await db.run(() => runSnapshotRetentionChecks(db))
    const legacyHistoryFolder = path.join(root, 'history', 'snapshots')
    const legacyHistory = await seedLegacySnapshots(legacyHistoryFolder, legacyId)
    await db.close()
    workspace = undefined
    await rm(path.join(root, '.index/workspace.db'))
    const reopened = workspace = await Workspace.open(root, () => {})
    assert.equal((await reopened.read(legacyId)).content, oldSource)
    assert.deepEqual((await reopened.history(legacyId)).map(item => item.key), legacyHistory.slice(-5).reverse())
    assert.equal((await readdir(legacyHistoryFolder)).filter(name => name.includes('-' + legacyId + '-')).length, 5)
    assert.equal(reopened.db.task(task.id).scheduledStart, 100)
    assert.equal(reopened.db.task(task.id).dueDate, '2026-12-05')
    assert.equal(reopened.db.events(0, 300)[0].id, event.id)
    assert.equal(reopened.timeline(milestone.id)[0].id, daily.id)
    assert.equal(reopened.db.backlinks('doc', target.id).length, 1)
    await reopened.run(() => reopened.delete(target.id))
    assert.throws(() => reopened.db.document(target.id), { code: 'NOT_FOUND' })
    assert.equal((await reopened.trash()).length, 1)
    await reopened.run(() => runOrganizerChecks(reopened))
    await reopened.run(() => runTaskTimingChecks(reopened))
    await reopened.close()
    workspace = undefined
    await runPortabilityChecks(root)
    const settings = path.join(root, 'settings.json')
    const secondary = await mkdtemp(path.join(root, 'secondary-'))
    await writeFile(settings, JSON.stringify({ active: root, recent: [secondary] }))
    const session = await WorkspaceSession.open(settings, root, undefined, () => {})
    try {
      await assert.rejects(session.select(smokeWindow, path.join(root, 'unauthorized'), () => {}), { code: 'FORBIDDEN' })
      const selected = await session.select(smokeWindow, secondary, () => {})
      assert.equal(selected?.root, secondary)
      assert.equal((await session.workspace.tree()).folders[0].documents.length, 0)
      assert.ok((await readdir(path.join(secondary, 'data'))).includes('events.json'))
      await session.workspace.run(() => session.workspace.create({ title: '第二个工作区' }))
      await session.select(smokeWindow, root, () => {})
      assert.equal(session.workspace.db.backlinks('doc', first.id)[0].sourceDocId, reference.id)
    } finally { await session.workspace.close() }
    const persisted = await WorkspaceSession.open(settings, secondary, undefined, () => {})
    try { assert.equal(persisted.workspace.root, root) }
    finally { await persisted.workspace.close() }

    const absentPath = path.join(root, 'removed-drive')
    await writeFile(settings, JSON.stringify({ active: absentPath, recent: [root] }))
    const fallback = await WorkspaceSession.open(settings, secondary, undefined, () => {})
    try {
      assert.equal(fallback.workspace.root, secondary)
      assert.equal(fallback.unavailableRoot, absentPath)
      assert.ok(fallback.recent().includes(absentPath))
      assert.equal(JSON.parse(await readFile(settings, 'utf8')).active, absentPath)
      await fallback.select(smokeWindow, root, () => {})
      assert.equal(fallback.unavailableRoot, undefined)
    } finally { await fallback.workspace.close() }

    const brokenRoot = path.join(root, 'broken-migration')
    const brokenFile = path.join(brokenRoot, 'data', 'notebooks', 'broken.md')
    await mkdir(path.dirname(brokenFile), { recursive: true })
    const invalidMarkdown = '---\nid: invalid\n---\n'
    await writeFile(brokenFile, invalidMarkdown)
    await assert.rejects(Workspace.open(brokenRoot, () => {}), { code: 'INVALID_MARKDOWN' })
    assert.equal(await readFile(brokenFile, 'utf8'), invalidMarkdown)
    assert.ok(!(await readdir(path.join(brokenRoot, 'data'))).includes('weiyi-store'))
    await writeFile(brokenFile, '# repaired\n')
    const repaired = await Workspace.open(brokenRoot, () => {})
    try { assert.equal(repaired.db.documents().length, 1) }
    finally { await repaired.close() }
    console.log('后端端到端检查通过')
  } finally {
    unregister?.()
    window?.destroy()
    await workspace?.close()
    await rm(root, { recursive: true, force: true })
  }
}
