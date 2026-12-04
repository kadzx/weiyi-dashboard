import { readFile } from 'node:fs/promises'
import { localDate } from '../../shared/utils/dates'
import { organizerSchema, type ArchiveInput, type CollectionRow, type LocalGraph, type Mention, type MentionInput, type Neighbor,
  type OrganizerAction, type OrganizerData } from '../../shared/organizer'
import { wikiReference } from '../../shared/utils/wiki-links'
import { findMentions, linkMention } from '../parser/markdown'
import { atomicWrite, BackendError, isMissing, newId, safePath } from '../storage/files'
import type { Workspace } from './workspace'

function offsetDate(value: string, days: number): string {
  const date = new Date(value + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export class Organizer {
  constructor(private readonly workspace: Workspace) {}

  private filename() { return safePath(this.workspace.root, 'data/organizer.json') }

  async read(): Promise<OrganizerData> {
    try { return organizerSchema.parse(JSON.parse(await readFile(await this.filename(), 'utf8'))) }
    catch (error) {
      if (!isMissing(error)) throw new BackendError('INVALID_DATA', '无法读取工作区的整理数据')
      return { version: 1, pinned: [], favorites: [], inbox: [], collections: [], projects: [] }
    }
  }

  private async write(data: OrganizerData) {
    await atomicWrite(await this.filename(), JSON.stringify(organizerSchema.parse(data), null, 2))
    return data
  }

  async change(action: OrganizerAction): Promise<OrganizerData> {
    const data = await this.read()
    const db = this.workspace.db
    switch (action.type) {
      case 'pin':
        if (action.enabled) db.document(action.docId)
        data.pinned = data.pinned.filter(id => id !== action.docId)
        if (action.enabled) data.pinned.unshift(action.docId)
        break
      case 'favorite':
        if (action.enabled) {
          db.document(action.docId)
          if (action.blockId && db.block(action.blockId)?.docId !== action.docId) {
            throw new BackendError('NOT_FOUND', '段落不存在')
          }
        }
        data.favorites = data.favorites.filter(item => item.docId !== action.docId || item.blockId !== action.blockId)
        if (action.enabled) data.favorites.unshift({ docId: action.docId, blockId: action.blockId, savedAt: Date.now() })
        break
      case 'capture':
        data.inbox.unshift({ id: newId(), text: action.text, createdAt: Date.now() })
        break
      case 'dismiss':
        data.inbox = data.inbox.filter(item => item.id !== action.id)
        break
      case 'save-collection': {
        const found = action.id && data.collections.find(item => item.id === action.id)
        if (action.id && !found) throw new BackendError('NOT_FOUND', '智能清单不存在')
        const folderId = this.workspace.organizerFolderId(action.value.folder)
        if (found) Object.assign(found, action.value, { folderId })
        else data.collections.push({ ...action.value, id: newId(), folderId })
        break
      }
      case 'delete-collection':
        data.collections = data.collections.filter(item => item.id !== action.id)
        break
      case 'save-project':
        db.document(action.value.docId)
        data.projects = data.projects.filter(item => item.docId !== action.value.docId)
        data.projects.push(action.value)
        break
      case 'delete-project':
        data.projects = data.projects.filter(item => item.docId !== action.docId)
        break
    }
    return this.write(data)
  }

  async archive(input: ArchiveInput) {
    const data = await this.read()
    const item = data.inbox.find(entry => entry.id === input.id)
    if (!item) throw new BackendError('NOT_FOUND', '收集项不存在')
    if (item.archivedDocId) {
      this.workspace.db.document(item.archivedDocId)
      return { id: item.archivedDocId, data }
    }
    const summary = item.text.split(/\r?\n/, 1)[0].trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .slice(0, 54).trim().replace(/[. ]+$/, '')
    const title = (input.task ? '待办 - ' : '收集 - ') + (summary || '未命名')
    const firstLine = item.text.split(/\r?\n/, 1)[0].replace(/^\s*[-+*]\s+\[[ xX-]\]\s*/, '')
    const taskText = input.due ? firstLine.replace(/\s*@due\(\d{4}-\d{2}-\d{2}\)/g, '') : firstLine
    const body = input.task ? '- [ ] ' + (taskText.trim() || summary || '未命名待办') +
      (input.due ? ' @due(' + input.due + ')' : '') +
      (/\r?\n/.test(item.text) ? '\n\n' + item.text.split(/\r?\n/).slice(1).join('\n') : '') : item.text
    const note = await this.workspace.createCapturedNote(item.id, input.folder, title, body + '\n')
    item.archivedDocId = note.id
    return { id: note.id, data: await this.write(data) }
  }

  async rows(id: string, today = localDate()): Promise<CollectionRow[]> {
    const state = await this.read()
    const filter = state.collections.find(item => item.id === id)
    if (!filter) throw new BackendError('NOT_FOUND', '智能清单不存在')
    const scope = filter.folderId ? this.workspace.organizerFolderPath(filter.folderId) : filter.folder
    if (scope === undefined) return []
    const when = filter.when
    const db = this.workspace.db
    const term = filter.text.toLocaleLowerCase()
    const searchable = term && filter.kind === 'notes' ? new Set(db.search(filter.text).map(doc => doc.id)) : undefined
    const monday = offsetDate(today, -((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7))
    const sunday = offsetDate(monday, 6)
    function dateMatches(date: string | null) {
      if (when === 'any') return true
      if (when === 'undated') return !date
      if (!date) return false
      if (when === 'today') return date === today
      if (when === 'week') return date >= monday && date <= sunday
      return date < today
    }
    const projectById = new Map(state.projects.map(project => [project.docId, project]))
    const docs = db.documents().filter(doc => {
      const prefix = scope.replace(/\/$/, '')
      return (!prefix || doc.relPath.startsWith(prefix + '/')) && (!filter.tag || doc.tags.includes(filter.tag))
    })
    const byId = new Map(docs.map(doc => [doc.id, doc]))
    const rows: CollectionRow[] = []
    if (filter.kind === 'notes') {
      for (const doc of docs) {
        const project = projectById.get(doc.id)
        const due = project?.due || doc.dailyDate
        if (!dateMatches(due) || (term && !searchable?.has(doc.id) && !doc.relPath.toLocaleLowerCase().includes(term))) continue
        rows.push({ key: doc.id, docId: doc.id, title: doc.title, path: doc.relPath, due })
      }
    } else {
      for (const task of db.tasks()) {
        if (task.status === 'cancelled' || (filter.status !== 'all' && task.status !== filter.status)) continue
        const doc = byId.get(task.docId)
        if (!doc || !dateMatches(task.dueDate) || (term && !task.content.toLocaleLowerCase().includes(term))) continue
        rows.push({ key: task.id, docId: task.docId, blockId: task.id, title: task.content,
          path: doc.relPath, due: task.dueDate, done: task.status === 'done' })
      }
    }
    return rows.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title, 'zh-CN')).slice(0, 300)
  }

  async mentions(id: string): Promise<Mention[]> {
    const target = this.workspace.db.document(id)
    const hits: Mention[] = []
    for (const entry of this.workspace.db.search(target.title)) {
      if (entry.id === id) continue
      const note = await this.workspace.read(entry.id)
      for (const mention of findMentions(note.content, target.title)) {
        hits.push({ ...mention, sourceId: entry.id, title: entry.title, path: entry.relPath, revision: note.revision })
        if (hits.length >= 80) return hits
      }
    }
    return hits
  }

  async convertMention(input: MentionInput) {
    const target = this.workspace.db.document(input.targetId)
    const source = await this.workspace.read(input.sourceId)
    if (source.id === target.id || source.revision !== input.revision) {
      throw new BackendError('CONFLICT', '引用来源已经变更，请刷新提及列表')
    }
    return this.workspace.save(source.id,
      linkMention(source.content, target.title, input.line, wikiReference(target.id, target.title)), input.revision)
  }

  graph(id: string): LocalGraph {
    const db = this.workspace.db
    db.document(id)
    const docs = db.documents()
    const byId = new Map(docs.map(doc => [doc.id, doc]))
    const byTitle = new Map<string, string | null>()
    for (const doc of docs) byTitle.set(doc.title, byTitle.has(doc.title) ? null : doc.id)
    function summarize(targets: (string | null | undefined)[]) {
      const result = new Map<string, Neighbor>()
      for (const key of targets) {
        if (!key || key === id) continue
        const doc = byId.get(key)
        if (!doc) continue
        const neighbor = result.get(key)
        if (neighbor) neighbor.count++
        else result.set(key, { docId: key, title: doc.title, path: doc.relPath, count: 1 })
      }
      return [...result.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, 'zh-CN')).slice(0, 30)
    }
    return {
      incoming: summarize(db.backlinks('doc', id).map(link => link.sourceDocId)),
      outgoing: summarize(db.outgoing(id).map(link => link.kind === 'block' ? db.block(link.target)?.docId :
        byId.has(link.target) ? link.target : byTitle.get(link.target)))
    }
  }
}
