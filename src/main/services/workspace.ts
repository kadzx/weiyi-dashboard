import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, constants, link, mkdir, readFile, readdir, realpath, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { watch, type FSWatcher } from 'chokidar'
import { z } from 'zod'
import { eventRecord, milestoneRecord, type BlockCandidate, type CalendarEvent, type DocumentTree, type HistoryEntry, type Milestone, type Task, type TrashEntry, type Validated, type WorkspaceCheck } from '../../shared/ipc-channels'
import { nextTaskDate, shiftTaskTime, writeTaskTiming } from '../../shared/utils/taskTiming'
import { countUp, localDate } from '../../shared/utils/dates'
import { IndexDb } from '../db'
import { mimeType, startMedia } from '../media/server'
import { bindBlock, editTask, instantiateTemplate, parseNote, referenceableBlocks, renameLinks, setMetadata } from '../parser/markdown'
import { atomicWrite, BackendError, checkName, digest, isMissing, newId, safePath, timestamp } from '../storage/files'

import { DocumentStore, storeFolder } from '../storage/document-store'
import { decodeDocument, parseDocument } from '../storage/document-format'
import { lockWorkspace } from '../storage/workspace-lock'
import { recentNoteSnapshots, trimNoteSnapshots, writeNoteSnapshot } from '../storage/note-history'
import { assetReferences, assetSource, editAssetReferences } from '../storage/markdown-assets'
import { hashFile, publishDirectory, requireOutside, walkFiles } from '../storage/workspace-bundle'

export class Workspace {
  private pending: Promise<unknown> = Promise.resolve()
  private readonly writes = new Map<string, { time: number; hash: string }>()
  private watcher?: FSWatcher
  private media?: Awaited<ReturnType<typeof startMedia>>
  private events: CalendarEvent[] = []
  private milestones: Milestone[] = []
  private onChange: (relative: string) => void = () => {}
  private closing = false
  private dirty = false
  private recovered: string | null = null

  private constructor(readonly root: string, private readonly data: string, readonly db: IndexDb,
    private readonly documents: DocumentStore, private readonly unlock: () => Promise<void>) {}

  static async open(root: string, onChange: (relative: string) => void) {
    await mkdir(root, { recursive: true })
    root = await realpath(root)
    const unlock = await lockWorkspace(root)
    let workspace: Workspace | undefined
    try {
      const config = await readFile(await safePath(root, 'conf/conf.json'), 'utf8').catch(error => {
        if (!isMissing(error)) throw error
      })
      if (config && /"kernelVersion"\s*:/.test(config)) {
        throw new BackendError('FOREIGN_WORKSPACE', '这是思源原生工作区，请另选目录并从思源导出 Markdown 后导入')
      }
      for (const folder of ['data/notebooks', 'data/daily', 'data/assets', 'history/trash', 'history/snapshots', '.index']) {
        await mkdir(await safePath(root, folder), { recursive: true })
      }
      const data = await safePath(root, 'data')
      const documents = await DocumentStore.open(data)
      const opened = new Workspace(root, data, new IndexDb(await safePath(root, '.index/workspace.db')), documents, unlock)
      workspace = opened
      opened.setOnChange(onChange)
      await opened.run(async () => {
        await opened.startWatcher()
        await opened.rebuild()
        await opened.finishRecovery()
        opened.media = await startMedia(opened.data)
        await trimNoteSnapshots(root).catch(error => console.error('清理旧版本失败', error))
      })
      return opened
    } catch (error) {
      if (workspace) await workspace.close()
      else await unlock()
      throw error
    }
  }

  private async startWatcher() {
    const watcher = this.watcher = watch(
      [storeFolder, 'events.json', 'milestones.json'].map(name => path.join(this.data, name)),
      { ignoreInitial: true, followSymlinks: false, awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 50 } }
    )
    watcher.on('error', error => console.error('工作区监听失败', error))
    const ready = new Promise<void>((resolve, reject) => {
      watcher.once('ready', resolve)
      watcher.once('error', reject)
    })
    watcher.on('all', (event, filename) => {
      if (this.closing || !['add', 'change', 'unlink', 'addDir', 'unlinkDir'].includes(event)) return
      const rel = path.relative(this.data, filename).split(path.sep).join('/')
      if (event === 'addDir' || event === 'unlinkDir') {
        this.onChange(rel)
        return
      }
      if (!rel.endsWith('.json')) return
      void this.run(() => this.externalChange(rel))
        .catch(error => console.error('外部修改索引失败', rel, error))
    })
    await ready
  }

  setOnChange(listener: (relative: string) => void) { this.onChange = listener }

  run<T>(action: () => T | Promise<T>): Promise<T> {
    if (this.closing) return Promise.reject(new BackendError('UNAVAILABLE', '工作区正在关闭'))
    const next = this.pending.then(async () => {
      if (this.dirty) { await this.rebuild(); await this.finishRecovery(); this.dirty = false }
      return action()
    })
    this.pending = next.catch(() => undefined)
    return next
  }

  private journalPath() { return safePath(this.root, 'history/pending-operation.json') }

  private async finishRecovery() {
    const filename = await this.journalPath()
    const raw = await readFile(filename, 'utf8').catch(error => {
      if (!isMissing(error)) throw error
    })
    if (!raw) return
    const record = z.object({ operation: z.string() }).parse(JSON.parse(raw))
    this.recovered = record.operation
    await rm(filename, { force: true })
  }

  async durable<T>(operation: string, action: () => Promise<T>) {
    const filename = await this.journalPath()
    await atomicWrite(filename, JSON.stringify({ operation, time: Date.now() }))
    try {
      const result = await action()
      await rm(filename, { force: true })
      return result
    } catch (error) {
      this.dirty = true
      throw error
    }
  }

  async close() {
    this.closing = true
    this.media?.close()
    await this.pending
    try {
      await this.watcher?.close()
      this.db.close()
    } finally { await this.unlock() }
  }

  private async json<T>(name: string, schema: z.ZodType<T[]>): Promise<T[]> {
    const file = await safePath(this.data, name)
    try {
      return schema.parse(JSON.parse(await readFile(file, 'utf8')))
    } catch (error) {
      if (!isMissing(error)) throw new BackendError('INVALID_DATA', name + ' 不是有效的工作区数据')
      await this.write(name, '[]\n')
      return []
    }
  }

  private async refreshEvents() {
    const events = await this.json('events.json', z.array(eventRecord))
    this.db.indexEvents(events)
    this.events = events
  }

  private async refreshMilestones() {
    const milestones = await this.json('milestones.json', z.array(milestoneRecord))
    this.db.indexMilestones(milestones)
    this.milestones = milestones
  }

  private async rebuild() {
    await this.refreshEvents()
    await this.refreshMilestones()
    this.db.clearNotes()
    let count = 0
    for (const { relative } of this.documents.files()) {
      try { await this.indexFile(relative) } catch (error) {
        if (!(error instanceof BackendError) && !isMissing(error)) throw error
        console.error('无法索引文档', relative, error)
      }
      if (++count % 32 === 0) await setImmediate()
    }
  }

  private async externalChange(relative: string) {
    if (relative === storeFolder + '/catalog.json') {
      const previous = this.documents.revision()
      if (!(await this.documents.reload())) throw new BackendError('INVALID_DATA', '目录清单已从磁盘移除')
      if (previous !== this.documents.revision()) {
        await this.rebuild()
        this.onChange('notebooks')
      }
      return
    }
    if (relative === 'events.json') await this.refreshEvents()
    else if (relative === 'milestones.json') await this.refreshMilestones()
    else {
      const id = path.posix.basename(relative, '.json')
      const logical = this.documents.pathForId(id)
      if (!logical) return
      const previous = this.writes.get(logical)
      if (previous && Date.now() - previous.time <= 1000) {
        const content = await this.readSource(logical).catch(error => { if (!isMissing(error)) throw error })
        if (content !== undefined && digest(content) === previous.hash) return
      }
      await this.indexFile(logical)
      this.onChange(logical)
      return
    }
    this.onChange(relative)
  }

  private async indexFile(relative: string) {
    try {
      const source = await this.readSource(relative)
      const candidate = parseNote(source, relative, this.documents.idForPath(relative))
      this.db.checkNote(candidate)
      if (candidate.content !== source) {
        await this.assertRevision(relative, digest(source))
        await this.writeDocument(relative, candidate.doc.id, candidate.content)
      }
      this.db.put(candidate)
    } catch (error) {
      if (isMissing(error)) this.db.removePath(relative)
      else throw error
    }
  }

  private readSource = (relative: string) => this.documents.read(relative)

  private async assertRevision(relative: string, revision: string) {
    const current = await this.readSource(relative)
    if (digest(current) !== revision) throw new BackendError('CONFLICT', '文件已在外部修改，请重新读取')
    return current
  }

  private async write(relative: string, content: string) {
    await atomicWrite(await safePath(this.data, relative), content)
  }

  private async writeDocument(relative: string, id: string, content: string) {
    const time = Date.now()
    for (const [name, write] of this.writes) if (time - write.time > 1000) this.writes.delete(name)
    this.writes.set(relative, { time, hash: digest(content) })
    try { await this.documents.write(id, content) } catch (error) { this.writes.delete(relative); throw error }
  }

  private indexAfterWrite(action: () => void) {
    try { action() } catch (error) {
      this.dirty = true
      console.error('文件已保存，索引更新失败', error)
      throw new BackendError('INDEX_STALE', '文件已写入，索引将在下次调用时重建')
    }
  }

  async history(id: string): Promise<HistoryEntry[]> {
    return recentNoteSnapshots(this.root, id)
  }

  async readHistory(id: string, key: string) {
    if (!(await this.history(id)).some(item => item.key === key)) {
      throw new BackendError('NOT_FOUND', '找不到此笔记的历史版本')
    }
    const file = await safePath(this.root, 'history/snapshots/' + key)
    return decodeDocument(parseDocument(await readFile(file, 'utf8'), id))
  }

  async restoreHistory(id: string, key: string, revision: string) {
    const previous = await this.readHistory(id, key)
    const current = await this.read(id)
    return this.save(id, setMetadata(previous, 'title', current.title), revision)
  }

  async check(): Promise<WorkspaceCheck> {
    const files = this.documents.files()
    const records = new Set(this.documents.docRecords())
    const issues: WorkspaceCheck['issues'] = []
    const docs = new Set(files.map(file => file.id))
    const titles = new Map<string, number>()
    const blocks = new Set<string>()
    const references: { path: string; type: 'doc' | 'block'; target: string }[] = []
    const assets = new Map<string, boolean>()
    for (const file of files) {
      try {
        const content = await this.readSource(file.relative)
        const note = parseNote(content, file.relative, file.id)
        titles.set(note.doc.title, (titles.get(note.doc.title) ?? 0) + 1)
        for (const block of note.blocks) {
          if (blocks.has(block.id)) issues.push({ kind: '重复块 ID', path: file.relative, detail: block.id })
          blocks.add(block.id)
        }
        for (const link of note.links) references.push({ path: file.relative, type: link.kind, target: link.target })
        for (const asset of assetReferences(content)) {
          if (!assets.has(asset)) {
            const valid = await safePath(this.data, decodeURIComponent(asset))
              .then(filename => stat(filename)).then(info => info.isFile()).catch(() => false)
            assets.set(asset, valid)
          }
          if (!assets.get(asset)) issues.push({ kind: '缺少附件', path: file.relative, detail: asset })
        }
        if (!this.db.byPath(file.relative)) issues.push({ kind: '缺少索引', path: file.relative, detail: file.id })
      } catch (error) {
        issues.push({ kind: '正文无法读取', path: file.relative, detail: error instanceof Error ? error.message : file.id })
      }
    }
    for (const link of references) {
      const count = link.type === 'block' ? Number(blocks.has(link.target)) :
        docs.has(link.target) ? 1 : titles.get(link.target) ?? 0
      if (count !== 1) issues.push({ kind: count ? '同名引用' : '断开引用', path: link.path, detail: link.target })
    }
    const folder = await safePath(this.data, storeFolder + '/docs')
    for (const item of await readdir(folder, { withFileTypes: true })) {
      if (item.isFile() && item.name.endsWith('.json') && !records.has(item.name.slice(0, -5))) {
        issues.push({ kind: '未挂载文件', path: storeFolder + '/docs/' + item.name, detail: '正文已保留，目录清单中找不到此 ID' })
      }
    }
    return { documents: files.length, indexed: this.db.documents().length, issues, recovered: this.recovered }
  }

  async reindex() {
    await this.rebuild()
    return this.check()
  }

  async blockCandidates(query: string): Promise<BlockCandidate[]> {
    const term = query.trim().normalize('NFKC').toLowerCase()
    const candidates: BlockCandidate[] = []
    const docs = term ? this.db.search(query).slice(0, 60) : this.db.documents().slice(0, 30)
    for (const entry of docs) {
      if (candidates.length >= 40) break
      const note = await this.read(entry.id)
      for (const block of referenceableBlocks(note.content)) {
        if (term && !block.content.normalize('NFKC').toLowerCase().includes(term) && block.id !== term) continue
        candidates.push({
          ...block, id: block.id ?? '', docId: note.id, revision: note.revision, persisted: Boolean(block.id)
        })
        if (candidates.length >= 40) break
      }
    }
    if (term && !candidates.some(block => block.id === term)) {
      const exact = this.db.searchBlocks(term).find(block => block.id === term)
      if (exact) candidates.unshift({ ...exact, revision: (await this.read(exact.docId)).revision, persisted: true })
    }
    return candidates
  }

  async bindReference(docId: string, line: number, revision: string) {
    const note = await this.read(docId)
    if (note.revision !== revision) throw new BackendError('CONFLICT', '目标笔记已更新，请重新搜索')
    const id = newId()
    await this.save(note.id, bindBlock(note.content, line, id), revision)
    const block = this.db.searchBlocks(id).find(candidate => candidate.id === id)
    if (!block) throw new BackendError('NOT_FOUND', '未能建立块引用')
    return block
  }

  async dailyTemplate() {
    const file = await safePath(this.data, 'daily-template.md')
    return readFile(file, 'utf8').catch(error => {
      if (!isMissing(error)) throw error
      return '# {{date}}\n\n## 今日计划\n\n## 记录\n'
    })
  }

  async saveDailyTemplate(body: string): Promise<null> {
    if (/^(?:\uFEFF)?---[ \t]*\r?\n/.test(body)) throw new BackendError('INVALID_INPUT', '日记模板请填写 Markdown 正文')
    await this.write('daily-template.md', body)
    return null
  }

  async carryDaily(date: string) {
    const yesterday = new Date(date + 'T00:00:00Z')
    yesterday.setUTCDate(yesterday.getUTCDate() - 1)
    const previous = yesterday.toISOString().slice(0, 10)
    const source = this.db.documents().find(doc => doc.dailyDate === previous)
    const sourceTasks = source ? this.db.tasks(undefined, 'todo').filter(task => task.docId === source.id) : []
    const note = await this.create({ title: date, dailyDate: date })
    const tasks = sourceTasks.filter(task => !task.repeat && !note.content.includes('@carry(' + task.id + ')'))
    if (tasks.length) {
      const lines = tasks.map(task => '- [ ] ' + task.content +
        (task.dueDate ? ' @due(' + task.dueDate + ')' : '') + ' ((' + task.id + ')) @carry(' + task.id + ')')
      await this.save(note.id, note.content.trimEnd() + '\n\n## 从 ' + previous + ' 延续\n\n' + lines.join('\n') + '\n', note.revision)
    }
    return { id: note.id, count: tasks.length }
  }

  async importMarkdownFolder(source: string, folder: string) {
    const root = await realpath(source)
    const target = this.notebookFolder(folder)
    this.documents.requireFolder(target)
    const notes: { relative: string; id: string; markdown: string }[] = []
    const planned = new Map<string, { source: string; relative: string; hash: string }>()
    const blockIds = new Set<string>()
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.') || entry.name === 'assets') continue
      for await (const file of walkFiles(root, checkName(entry.name))) {
        if (!/\.(?:md|markdown)$/i.test(file) || file.split('/').includes('assets')) continue
        const full = await safePath(root, file)
        if ((await stat(full)).size > 32 * 1024 * 1024) throw new BackendError('INVALID_DATA', 'Markdown 文件过大：' + file)
        const prefix = [...target.split('/'), ...file.split('/').slice(0, -1)].join('/')
        const relative = prefix + '/' + path.posix.basename(file, path.posix.extname(file)) + '.md'
        const content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(full))
        const replacements = new Map<string, string>()
        for (const reference of assetReferences(content)) {
          const local = assetSource(file, reference)
          const candidates = [local, decodeURIComponent(reference).replace(/^(?:\.\.?\/)+/, '')]
          let matches: string | undefined
          for (const asset of candidates) {
            const sourceFile = await safePath(root, asset).catch(() => undefined)
            if (sourceFile && (await stat(sourceFile).catch(error => { if (!isMissing(error)) throw error }))?.isFile()) {
              matches = sourceFile
              break
            }
          }
          if (!matches) throw new BackendError('NOT_FOUND', '缺少导入附件：' + file + ' → ' + reference)
          let asset = planned.get(matches)
          if (!asset) {
            const hash = await hashFile(matches)
            const extension = path.extname(matches).toLowerCase()
            if (!/^\.[a-z0-9]{1,12}$/.test(extension)) throw new BackendError('INVALID_INPUT', '附件扩展名无效：' + reference)
            asset = { source: matches, relative: 'assets/' + hash.slice(0, 32) + extension, hash }
            planned.set(matches, asset)
          }
          replacements.set(reference, asset.relative)
        }
        const note = parseNote(editAssetReferences(content, value => replacements.get(value) ?? value), relative)
        this.db.checkNote(note)
        for (const block of note.blocks) {
          if (blockIds.has(block.id)) throw new BackendError('CONFLICT', '导入文件包含相同的块 ID：' + block.id)
          blockIds.add(block.id)
        }
        notes.push({ relative, id: note.doc.id, markdown: note.content })
      }
    }
    if (!notes.length) throw new BackendError('NOT_FOUND', '该目录没有 Markdown 文件')
    return this.durable('批量导入 Markdown', async () => {
      await this.documents.createBatch(notes, [], async () => {
        for (const asset of planned.values()) {
          const destination = await safePath(this.data, asset.relative)
          const temporary = await safePath(this.data, 'assets/' + randomUUID() + '.tmp')
          try {
            await copyFile(asset.source, temporary, constants.COPYFILE_EXCL)
            if (await hashFile(temporary) !== asset.hash) throw new BackendError('CONFLICT', '附件在导入过程中发生变化')
            try { await link(temporary, destination) }
            catch (error) {
              if (!(typeof error === 'object' && error && 'code' in error && error.code === 'EEXIST')) throw error
              if (await hashFile(destination) !== asset.hash) throw new BackendError('CONFLICT', '工作区存在内容不同的同名附件')
            }
          } finally { await rm(temporary, { force: true }) }
        }
      })
      await this.rebuild()
      return { notes: notes.length, assets: new Set([...planned.values()].map(asset => asset.relative)).size }
    })
  }

  async exportMarkdownFolder(parent: string, folder: string) {
    await requireOutside(this.root, parent)
    const prefix = this.notebookFolder(folder)
    this.documents.requireFolder(prefix)
    return publishDirectory(parent, 'Weiyi笔记导出', async target => {
      const exported = new Set<string>()
      for (const file of this.documents.files(prefix)) {
        const relative = file.relative.slice(prefix.length + 1)
        const content = await this.readSource(file.relative)
        await atomicWrite(await safePath(target, relative), editAssetReferences(content, value => {
          const asset = decodeURIComponent(value)
          exported.add(asset)
          return path.posix.relative(path.posix.dirname(relative), asset)
        }))
      }
      for (const asset of exported) {
        const original = await safePath(this.data, asset)
        const destination = await safePath(target, asset)
        await mkdir(path.dirname(destination), { recursive: true })
        await copyFile(original, destination)
      }
    })
  }

  async tree() {
    const root: DocumentTree = { name: '', path: '', folders: [], documents: [] }
    const folders = new Map([['', root]])
    const notebooks: DocumentTree = { name: '笔记本', path: 'notebooks', folders: [], documents: [] }
    const daily: DocumentTree = { name: '日记', path: 'daily', folders: [], documents: [] }
    for (const folder of [notebooks, daily]) {
      folders.set(folder.path, folder)
      root.folders.push(folder)
    }
    for (const relative of this.documents.folders()) {
      const folder: DocumentTree = { name: path.posix.basename(relative), path: relative, folders: [], documents: [] }
      folders.set(relative, folder)
      folders.get(path.posix.dirname(relative))?.folders.push(folder)
    }
    for (const doc of this.db.documents()) {
      let parent = root
      for (const name of doc.relPath.split('/').slice(0, -1)) {
        const relative = parent.path ? parent.path + '/' + name : name
        let folder = folders.get(relative)
        if (!folder) {
          folder = { name, path: relative, folders: [], documents: [] }
          parent.folders.push(folder)
          folders.set(relative, folder)
        }
        parent = folder
      }
      parent.documents.push(doc)
    }
    for (const folder of folders.values()) folder.folders.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    return root
  }

  private notebookFolder(relative: string, maxDepth = 2) {
    const parts = relative ? relative.split('/') : []
    parts.forEach(checkName)
    if (parts.length > maxDepth) throw new BackendError('INVALID_PATH', '笔记本下只支持一级子目录')
    return ['notebooks', ...parts].join('/')
  }

  async createFolder(parent: string, name: string) {
    const relative = this.notebookFolder([parent, checkName(name)].filter(Boolean).join('/'))
    await this.documents.createFolder(relative)
    return relative
  }

  private async relocate(from: string, to: string, kind: 'doc' | 'folder') {
    await this.documents.move(from, to, kind)
    this.indexAfterWrite(() => this.db.relocate(from, to))
  }

  async moveFolder(relative: string, parent: string, name: string) {
    if (!relative) throw new BackendError('INVALID_PATH', '不能移动笔记本根目录')
    const from = this.notebookFolder(relative, Number.MAX_SAFE_INTEGER)
    const to = this.notebookFolder([parent, checkName(name)].filter(Boolean).join('/'))
    if (from === to) return to
    if (to.toLowerCase().startsWith(from.toLowerCase() + '/')) {
      throw new BackendError('INVALID_PATH', '不能移入自己的子目录')
    }
    const depth = to.split('/').length
    if (this.documents.folders().some(folder => folder.startsWith(from + '/') &&
        depth + folder.slice(from.length).split('/').length - 1 > 3)) {
      throw new BackendError('INVALID_PATH', '移动后会超过笔记本的目录层级')
    }
    await this.relocate(from, to, 'folder')
    return to
  }

  async moveNote(id: string, folder: string) {
    const note = this.db.document(id)
    if (!note.relPath.startsWith('notebooks/')) throw new BackendError('INVALID_PATH', '日记按日期归档')
    const target = this.notebookFolder(folder)
    await this.relocate(note.relPath, target + '/' + path.posix.basename(note.relPath), 'doc')
    return this.read(id)
  }

  mediaUrl() { return this.media!.url }

  organizerFolderId(path: string) { return this.documents.organizerFolderId(path) }
  organizerFolderPath(id: string) { return this.documents.organizerFolderPath(id) }

  async read(id: string) {
    const entry = this.db.document(id)
    const content = await this.readSource(entry.relPath)
    return { ...parseNote(content, entry.relPath, id).doc, content, revision: digest(content) }
  }

  async create(input: Validated<'doc:create'>) {
    const { dailyDate, title, folder } = input
    const relative = dailyDate ? 'daily/' + dailyDate.slice(0, 4) + '/' + dailyDate + '.md' :
      this.notebookFolder(folder ?? '') + '/' + checkName(title) + '.md'
    if (!dailyDate) this.documents.requireFolder(this.notebookFolder(folder ?? ''))
    if (dailyDate) {
      const existing = this.documents.idForPath(relative)
      if (existing !== undefined) {
        await this.indexFile(relative)
        return this.read(this.db.byPath(relative)!.id)
      }
    }
    const body = dailyDate ? instantiateTemplate((await this.dailyTemplate()).replaceAll('{{date}}', dailyDate)) : ''
    const note = parseNote(setMetadata(body, 'title', title), relative)
    this.db.checkNote(note)
    await this.documents.createNote(relative, note.doc.id, note.content)
    this.indexAfterWrite(() => this.db.put(note))
    return this.read(note.doc.id)
  }

  async createCapturedNote(id: string, folder: string, title: string, content: string) {
    const existing = this.documents.pathForId(id)
    if (existing) {
      await this.indexFile(existing)
      return this.read(id)
    }
    const target = this.notebookFolder(folder)
    this.documents.requireFolder(target)
    const name = checkName(title)
    let relative = target + '/' + name + '.md'
    if (this.documents.idForPath(relative)) relative = target + '/' + name + ' (' + id + ').md'
    const body = setMetadata(setMetadata(content, 'id', id), 'title', title)
    const note = parseNote(body, relative, id)
    this.db.checkNote(note)
    await this.documents.createNote(relative, id, note.content)
    this.indexAfterWrite(() => this.db.put(note))
    return this.read(id)
  }

  async importMarkdown(filename: string, folder: string) {
    const target = this.notebookFolder(folder)
    this.documents.requireFolder(target)
    if (!/\.md$/i.test(filename) && !/\.markdown$/i.test(filename)) {
      throw new BackendError('INVALID_INPUT', '请选择 Markdown 文件')
    }
    if ((await stat(filename)).size > 32 * 1024 * 1024) {
      throw new BackendError('INVALID_INPUT', 'Markdown 文件超过 32 MB')
    }
    const title = checkName(path.basename(filename, path.extname(filename)))
    const relative = target + '/' + title + '.md'
    const source = await readFile(filename)
    let content: string
    try { content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(source) }
    catch { throw new BackendError('INVALID_DATA', 'Markdown 文件必须使用 UTF-8 编码') }
    const note = parseNote(content, relative)
    this.db.checkNote(note)
    await this.documents.createNote(relative, note.doc.id, note.content)
    this.indexAfterWrite(() => this.db.put(note))
    return this.read(note.doc.id)
  }

  async exportMarkdown(id: string, filename: string) {
    if (path.extname(filename).toLowerCase() !== '.md') {
      throw new BackendError('INVALID_INPUT', '导出文件必须使用 .md 扩展名')
    }
    const note = await this.read(id)
    await atomicWrite(filename, note.content)
    return true
  }

  async save(id: string, content: string, revision: string) {
    const entry = this.db.document(id)
    const current = await this.assertRevision(entry.relPath, revision)
    const note = parseNote(content, entry.relPath, id)
    this.db.checkNote(note)
    if (current !== note.content) {
      const snapshot = await writeNoteSnapshot(this.root, id, current)
      try {
        await this.assertRevision(entry.relPath, revision)
        await this.writeDocument(entry.relPath, id, note.content)
      } catch (error) {
        await rm(snapshot, { force: true }).catch(cause => console.error('回收未提交版本失败', cause))
        throw error
      }
      await trimNoteSnapshots(this.root, id).catch(error => console.error('清理旧版本失败', id, error))
    }
    this.indexAfterWrite(() => this.db.put(note))
    return { ...note.doc, content: note.content, revision: digest(note.content) }
  }

  async trash(): Promise<TrashEntry[]> {
    const directory = await safePath(this.root, 'history/trash')
    const entries = this.documents.trash()
    const schema = z.object({
      key: z.uuid(), originalPath: z.string(), title: z.string(),
      kind: z.enum(['doc', 'folder']), deletedAt: z.number()
    })
    for (const item of await readdir(directory, { withFileTypes: true })) {
      if (!item.isDirectory() || !z.uuid().safeParse(item.name).success || this.documents.isLegacyRestored(item.name)) continue
      const base = 'history/trash/' + item.name
      try {
        const entry = schema.parse(JSON.parse(await readFile(await safePath(this.root, base + '/entry.json'), 'utf8')))
        await stat(await safePath(this.root, base + '/content'))
        if (entry.key === item.name) entries.push(entry)
      } catch (error) {
        if (!isMissing(error)) console.error('无法读取回收站条目', item.name, error)
      }
    }
    return entries.sort((a, b) => b.deletedAt - a.deletedAt)
  }

  async restore(key: string): Promise<null> {
    if (await this.documents.restore(key)) { await this.rebuild(); return null }
    const entry = (await this.trash()).find(item => item.key === key)
    if (!entry) throw new BackendError('NOT_FOUND', '回收站条目不存在')
    const relative = entry.originalPath
    if (!relative.startsWith('notebooks/') && !relative.startsWith('daily/')) {
      throw new BackendError('INVALID_PATH', '回收站记录中的路径无效')
    }
    const base = await safePath(this.root, 'history/trash/' + key)
    await this.documents.restoreLegacy(base, entry)
    await this.rebuild()
    return null
  }

  async deleteFolder(relative: string, expectedCount: number): Promise<null> {
    if (!relative) throw new BackendError('INVALID_PATH', '不能删除笔记本根目录')
    const folder = this.notebookFolder(relative, Number.MAX_SAFE_INTEGER)
    if (this.documents.files(folder).length !== expectedCount) {
      throw new BackendError('CONFLICT', '目录中的笔记数量已变化，请刷新后重新确认')
    }
    await this.documents.remove(folder, path.posix.basename(folder), 'folder')
    this.indexAfterWrite(() => {
      for (const doc of this.db.documents()) if (doc.relPath.startsWith(folder + '/')) this.db.removePath(doc.relPath)
    })
    return null
  }

  async delete(id: string): Promise<null> {
    const entry = this.db.document(id)
    await this.documents.remove(entry.relPath, entry.title, 'doc')
    this.indexAfterWrite(() => this.db.removePath(entry.relPath))
    return null
  }

  async rename(id: string, title: string) {
    const note = await this.read(id)
    const relative = note.dailyDate ? note.relPath : path.posix.dirname(note.relPath) + '/' + checkName(title) + '.md'
    const moved = relative !== note.relPath
    if (moved && relative.toLowerCase() !== note.relPath.toLowerCase()) this.documents.requireFree(relative)
    const documents = this.db.documents()
    const uniqueTitle = documents.filter(doc => doc.title === note.title).length === 1
    if (uniqueTitle && note.title !== title &&
        documents.some(doc => doc.id !== id && doc.title === title) &&
        this.db.backlinks('doc', id).some(link => link.target === note.title)) {
      throw new BackendError('CONFLICT', '新标题会导致现有双链指向不明确')
    }
    const own = uniqueTitle ? renameLinks(note.content, note.title, title) : note.content
    const newContent = setMetadata(own, 'title', title)
    if (moved) {
      // Save at the existing path first so a failed move leaves a valid source document.
      await this.save(id, newContent, note.revision)
      await this.relocate(note.relPath, relative, 'doc')
    } else await this.save(id, newContent, note.revision)
    if (uniqueTitle && note.title !== title) {
      for (const entry of documents) {
        if (entry.id === id) continue
        const source = await this.read(entry.id)
        const updated = renameLinks(source.content, note.title, title)
        if (updated !== source.content) await this.save(entry.id, updated, source.revision)
      }
    }
    return this.read(id)
  }

  async createTask(input: Validated<'todo:create'>, seriesId?: string) {
    const { date, title, schedule, repeat, remindBeforeMin } = input
    if (!seriesId && /@(?:due|schedule|priority|repeat|remind|series)\([^)]*\)/.test(title)) {
      throw new BackendError('INVALID_INPUT', '请通过待办表单设置日期、排期、重复和提醒')
    }
    if (remindBeforeMin != null && !schedule) {
      throw new BackendError('INVALID_INPUT', '请先设置开始和结束时间')
    }
    const note = await this.create({ title: date, dailyDate: date })
    const id = newId()
    const newline = note.content.includes('\r\n') ? '\r\n' : '\n'
    const prefix = note.content && !note.content.endsWith('\n') ? newline : ''
    const times = schedule ? ' @schedule(' + schedule.startTime + ',' + schedule.endTime + ')' : ''
    const timing = writeTaskTiming(repeat ?? null, remindBeforeMin ?? null, seriesId ?? (repeat ? id : null))
    const line = '- [ ] ' + title + times + timing + ' ^' + id + newline
    await this.save(note.id, note.content + prefix + line, note.revision)
    if (seriesId) this.onChange(note.relPath)
    return this.db.task(id)
  }

  async updateTask(id: string, change: Parameters<typeof editTask>[2]) {
    const task = this.db.task(id)
    const note = await this.read(task.docId)
    await this.save(note.id, editTask(note.content, id, change), note.revision)
    if ('done' in change && change.done && task.repeat) {
      await this.maintainRecurringTasks().catch(error => console.error('生成重复待办失败', error))
    }
    return this.db.task(id)
  }

  async updateTaskOptions({ id, schedule, repeat, remindBeforeMin }: Validated<'todo:options'>) {
    const task = this.db.task(id)
    const start = schedule?.startTime ?? task.scheduledStart
    if (remindBeforeMin !== null && start === null) {
      throw new BackendError('INVALID_INPUT', '请先设置开始和结束时间')
    }
    if (repeat && !task.dueDate && start === null) {
      throw new BackendError('INVALID_INPUT', '请先为重复待办设置截止日期或排期')
    }
    return this.updateTask(id, { timing: {
      schedule, repeat, remindBeforeMin, seriesId: task.seriesId ?? (repeat ? id : null)
    } })
  }

  async maintainRecurringTasks(today = localDate()) {
    const latest = new Map<string, { date: string; task: Task }>()
    for (const task of this.db.tasks()) {
      if (!task.repeat && !task.seriesId) continue
      const date = task.dueDate ?? (task.scheduledStart === null ? null : localDate(new Date(task.scheduledStart)))
      if (!date) continue
      const key = task.seriesId ?? task.id
      const previous = latest.get(key)
      if (!previous || previous.date < date) latest.set(key, { date, task })
    }
    for (const [seriesId, { date, task }] of latest) {
      if (!task.repeat || task.status === 'cancelled' || (task.status === 'todo' && date >= today)) continue
      const next = nextTaskDate(date, task.repeat, today)
      const schedule = task.scheduledStart === null || task.scheduledEnd === null ? undefined : {
        startTime: shiftTaskTime(task.scheduledStart, date, next),
        endTime: shiftTaskTime(task.scheduledEnd, date, next)
      }
      await this.createTask({
        date: next, title: task.content, schedule, repeat: task.repeat,
        remindBeforeMin: schedule ? task.remindBeforeMin ?? undefined : undefined
      }, seriesId)
    }
  }

  taskReminders(from: number, to: number) {
    return this.db.tasks(undefined, 'todo').filter(task => {
      if (task.scheduledStart === null || task.remindBeforeMin === null) return false
      const trigger = task.scheduledStart - task.remindBeforeMin * 60000
      return trigger > from && trigger <= to
    })
  }

  async postpone(date: string) {
    const byDocument = new Map<string, string[]>()
    for (const task of this.db.tasks(undefined, 'todo')) {
      if (!task.dueDate || task.dueDate >= date) continue
      const ids = byDocument.get(task.docId) ?? []
      ids.push(task.id)
      byDocument.set(task.docId, ids)
    }
    let count = 0
    for (const [docId, ids] of byDocument) {
      const note = await this.read(docId)
      const content = ids.reduce((source, id) => editTask(source, id, { date }), note.content)
      await this.save(docId, content, note.revision)
      count += ids.length
    }
    return count
  }

  private assetName(original: string, hash: string) {
    if (!mimeType(original)) throw new BackendError('UNSUPPORTED_MEDIA', '不支持此图片或视频格式')
    return 'assets/' + timestamp() + '-' + hash.slice(0, 8) + path.extname(original).toLowerCase()
  }

  async importBuffer(name: string, data: Uint8Array) {
    const relative = this.assetName(name, digest(data))
    await atomicWrite(await safePath(this.data, relative), data)
    return relative
  }

  async importFile(filename: string) {
    if (!mimeType(filename)) throw new BackendError('UNSUPPORTED_MEDIA', '不支持此图片或视频格式')
    const temporary = await safePath(this.data, 'assets/' + randomUUID() + '.tmp')
    try {
      await copyFile(filename, temporary, constants.COPYFILE_EXCL)
      const hash = createHash('sha256')
      for await (const part of createReadStream(temporary)) hash.update(part)
      const relative = this.assetName(filename, hash.digest('hex'))
      const target = await safePath(this.data, relative)
      try { await link(temporary, target) }
      catch (error) {
        if (!(typeof error === 'object' && error && 'code' in error && error.code === 'EEXIST')) throw error
      }
      return relative
    } finally {
      await rm(temporary, { force: true })
    }
  }

  private async writeEvents(values: CalendarEvent[]) {
    await this.write('events.json', JSON.stringify(values, null, 2) + '\n')
    this.events = values
    this.indexAfterWrite(() => this.db.indexEvents(values))
  }

  async upsertEvent(value: Validated<'event:upsert'>) {
    await this.refreshEvents()
    const record = { ...value, id: value.id ?? newId() }
    await this.writeEvents([...this.events.filter(item => item.id !== record.id), record])
    return record
  }

  async deleteEvent(id: string): Promise<null> {
    await this.refreshEvents()
    await this.writeEvents(this.events.filter(item => item.id !== id))
    return null
  }

  private async writeMilestones(values: Milestone[]) {
    await this.write('milestones.json', JSON.stringify(values, null, 2) + '\n')
    this.milestones = values
    this.indexAfterWrite(() => this.db.indexMilestones(values))
  }

  async upsertMilestone(value: Validated<'milestone:upsert'>) {
    await this.refreshMilestones()
    const prior = this.milestones.find(item => item.id === value.id)
    const record = { ...value, id: value.id ?? newId(), createdAt: prior?.createdAt ?? Date.now() }
    await this.writeMilestones([...this.milestones.filter(item => item.id !== record.id), record])
    return this.summarize(record)
  }

  async deleteMilestone(id: string): Promise<null> {
    await this.refreshMilestones()
    await this.writeMilestones(this.milestones.filter(item => item.id !== id))
    return null
  }

  private summarize(value: Milestone, today = localDate()) {
    return { ...value, ...countUp(value.startDate, today, value.includeStartDay) }
  }

  listMilestones(today = localDate()) {
    return this.milestones.map(item => this.summarize(item, today))
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || a.createdAt - b.createdAt)
  }

  timeline(id: string) {
    const milestone = this.milestones.find(item => item.id === id)
    if (!milestone) throw new BackendError('NOT_FOUND', '正数日不存在')
    const tag = milestone.linkedTag
    return this.db.documents().filter(doc => doc.id === milestone.linkedDocId || (tag && doc.tags.includes(tag)))
      .sort((a, b) => (b.dailyDate ?? b.id.slice(0, 8).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'))
        .localeCompare(a.dailyDate ?? a.id.slice(0, 8).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')))
  }

  eventReminders(from: number, to: number) {
    return this.events.filter(event => {
      const trigger = event.startTime - event.remindBeforeMin * 60000
      return trigger >= from && trigger <= to
    })
  }
}
