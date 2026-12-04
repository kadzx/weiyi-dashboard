import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import type { TrashEntry } from '../../shared/ipc-channels'
import { parseNote } from '../parser/markdown'
import { decodeDocument, encodeDocument, entityId, parseDocument } from './document-format'
import { atomicWrite, BackendError, checkName, isMissing, newId, safePath } from './files'

export const storeFolder = 'weiyi-store'
const rootIds = ['notebooks', 'daily'] as const
const parentId = z.union([entityId, z.enum(rootIds)])
const name = z.string().min(1).refine(value => {
  try { checkName(value); return true } catch { return false }
})
const folderSchema = z.object({ id: entityId, parent: parentId, name })
const noteSchema = z.object({ id: entityId, parent: parentId, name })
const trashSchema = z.object({
  key: z.uuid(), originalPath: z.string(), title: z.string(), kind: z.enum(['doc', 'folder']),
  deletedAt: z.number(), folders: z.array(folderSchema), notes: z.array(noteSchema)
})
const catalogSchema = z.object({
  version: z.literal(1), folders: z.array(folderSchema), notes: z.array(noteSchema), trash: z.array(trashSchema),
  restoredLegacy: z.array(z.uuid()).default([])
})
type Catalog = z.infer<typeof catalogSchema>
type Folder = z.infer<typeof folderSchema>
type NoteEntry = z.infer<typeof noteSchema>
type Located = { relative: string; id: string }

function key(relative: string) {
  return process.platform === 'win32' ? relative.toLowerCase() : relative
}

function catalogPaths(catalog: Catalog) {
  const ids = new Set<string>(rootIds)
  const folders = new Map<string, Folder>()
  for (const folder of catalog.folders) {
    if (ids.has(folder.id)) throw new BackendError('INVALID_DATA', '目录 ID 重复')
    ids.add(folder.id)
    folders.set(folder.id, folder)
  }
  const resolved = new Map<string, string>(rootIds.map(id => [id, id]))
  const visiting = new Set<string>()
  function resolve(id: string): string {
    const known = resolved.get(id)
    if (known) return known
    const folder = folders.get(id)
    if (!folder || visiting.has(id)) throw new BackendError('INVALID_DATA', '目录层级有循环或缺少父目录')
    visiting.add(id)
    const relative = resolve(folder.parent) + '/' + folder.name
    visiting.delete(id)
    resolved.set(id, relative)
    return relative
  }
  const occupied = new Set<string>()
  const locations = new Map<string, Located>()
  function add(relative: string, id: string) {
    const location = key(relative)
    if (occupied.has(location)) throw new BackendError('CONFLICT', '目录中已存在同名文件或子目录')
    occupied.add(location)
    locations.set(location, { id, relative })
  }
  for (const id of [...rootIds, ...folders.keys()]) add(resolve(id), id)
  for (const note of catalog.notes) {
    if (ids.has(note.id)) throw new BackendError('CONFLICT', '文档 ID 重复')
    ids.add(note.id)
    add(resolve(note.parent) + '/' + note.name, note.id)
  }
  return locations
}

export class DocumentStore {
  private constructor(private readonly data: string, private catalog: Catalog, private storageName = storeFolder) {
    this.locations = catalogPaths(catalog)
  }

  private locations: Map<string, Located>

  static async open(data: string) {
    const store = new DocumentStore(data, { version: 1, folders: [], notes: [], trash: [], restoredLegacy: [] })
    if (await store.reload()) return store
    const final = await safePath(data, storeFolder)
    const existing = await stat(final).catch(error => { if (!isMissing(error)) throw error })
    if (existing) throw new BackendError('INVALID_DATA', '结构化工作区缺少目录清单，请从备份恢复 catalog.json')
    store.storageName = 'weiyi-migrate-' + randomUUID()
    const staging = await safePath(data, store.storageName)
    await mkdir(path.join(staging, 'docs'), { recursive: true })

    // Publish the catalog only after every old note has been validated and copied.
    const candidate = structuredClone(store.catalog)
    const blockIds = new Set<string>()
    const documentIds = new Set<string>()
    async function walk(parent: string, relative: string) {
      const entries = await readdir(await safePath(data, relative), { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue
        const next = relative + '/' + entry.name
        if (entry.isDirectory()) {
          const folderId = newId()
          candidate.folders.push({ id: folderId, parent, name: entry.name })
          await walk(folderId, next)
        } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
          const note = parseNote(await readFile(await safePath(data, next), 'utf8'), next)
          for (const block of note.blocks) {
            if (blockIds.has(block.id)) throw new BackendError('CONFLICT', '迁移遇到重复块 ID：' + block.id)
            blockIds.add(block.id)
          }
          if (documentIds.has(note.doc.id)) throw new BackendError('CONFLICT', '迁移遇到重复文档 ID：' + note.doc.id)
          documentIds.add(note.doc.id)
          candidate.notes.push({ id: note.doc.id, parent, name: entry.name })
          await store.writeById(note.doc.id, note.content)
          if (await store.readById(note.doc.id) !== note.content) throw new BackendError('INVALID_DATA', '迁移校验失败：' + next)
        }
      }
    }
    try {
      for (const root of rootIds) await walk(root, root)
      await store.publish(candidate)
      await rename(staging, final)
    } catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(console.error)
      throw error
    }
    store.storageName = storeFolder
    return store
  }

  revision() { return JSON.stringify(this.catalog) }

  async reload() {
    const filename = await safePath(this.data, this.storageName + '/catalog.json')
    try {
      const catalog = catalogSchema.parse(JSON.parse(await readFile(filename, 'utf8')))
      const locations = catalogPaths(catalog)
      this.catalog = catalog
      this.locations = locations
      return true
    } catch (error) {
      if (isMissing(error)) return false
      throw new BackendError('INVALID_DATA', '结构化工作区目录索引无法读取')
    }
  }

  private async publish(candidate: Catalog) {
    const locations = catalogPaths(catalogSchema.parse(candidate))
    await atomicWrite(await safePath(this.data, this.storageName + '/catalog.json'), JSON.stringify(candidate, null, 2) + '\n')
    this.catalog = candidate
    this.locations = locations
  }

  private folderId(relative: string) {
    const record = this.locations.get(key(relative))
    if (!record || (!rootIds.some(id => id === record.id) && !this.catalog.folders.some(folder => folder.id === record.id))) {
      throw new BackendError('NOT_FOUND', '目录不存在')
    }
    return record.id
  }

  requireFolder(relative: string) { this.folderId(relative) }

  requireFree(relative: string) {
    if (this.locations.has(key(relative))) throw new BackendError('CONFLICT', '目标位置已存在')
  }

  folders() {
    const ids = new Set(this.catalog.folders.map(folder => folder.id))
    return [...this.locations.values()].filter(item => ids.has(item.id)).map(item => item.relative)
      .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
  }

  files(prefix?: string) {
    const ids = new Set(this.catalog.notes.map(note => note.id))
    return [...this.locations.values()].filter(item => ids.has(item.id) &&
      (!prefix || item.relative.startsWith(prefix + '/')))
  }

  pathForId(id: string) {
    if (!this.catalog.notes.some(note => note.id === id)) return undefined
    return [...this.locations.values()].find(item => item.id === id)?.relative
  }

  private async readById(id: string) {
    entityId.parse(id)
    const raw = await readFile(await safePath(this.data, this.storageName + '/docs/' + id + '.json'), 'utf8')
    return decodeDocument(parseDocument(raw, id))
  }

  async read(relative: string) {
    const record = this.locations.get(key(relative))
    if (!record || !this.catalog.notes.some(note => note.id === record.id)) {
      throw new BackendError('NOT_FOUND', '文档不存在')
    }
    return this.readById(record.id)
  }

  private async writeById(id: string, markdown: string) {
    entityId.parse(id)
    await atomicWrite(await safePath(this.data, this.storageName + '/docs/' + id + '.json'),
      JSON.stringify(encodeDocument(id, markdown), null, 2) + '\n')
  }

  write(id: string, markdown: string) { return this.writeById(id, markdown) }

  docRecords() { return [...this.catalog.notes, ...this.catalog.trash.flatMap(entry => entry.notes)].map(note => note.id) }

  async createNote(relative: string, id: string, markdown: string) {
    await this.createBatch([{ relative, id, markdown }])
  }

  async createBatch(notes: { relative: string; id: string; markdown: string }[], folders: string[] = [],
    beforeWrite?: () => Promise<void>) {
    const candidate = structuredClone(this.catalog)
    const ids = new Set(this.docRecords())
    const ensureFolder = (relative: string) => {
      const dirs = relative.split('/')
      let parent = this.folderId(dirs[0])
    for (const segment of dirs.slice(1)) {
      const existing = candidate.folders.find(item => item.parent === parent && key(item.name) === key(segment))
      const folder = existing ?? { id: newId(), parent, name: checkName(segment) }
      if (!existing) candidate.folders.push(folder)
      parent = folder.id
    }
      return parent
    }
    for (const folder of folders) ensureFolder(folder)
    for (const note of notes) {
      if (ids.has(note.id)) throw new BackendError('CONFLICT', '文档 ID 已存在：' + note.relative)
      ids.add(note.id)
      const parent = ensureFolder(path.posix.dirname(note.relative))
      candidate.notes.push({ id: note.id, parent, name: checkName(path.posix.basename(note.relative)) })
    }
    catalogPaths(candidate)
    await beforeWrite?.()
    for (const note of notes) await this.writeById(note.id, note.markdown)
    await this.publish(candidate)
  }

  async createFolder(relative: string) {
    this.requireFree(relative)
    const candidate = structuredClone(this.catalog)
    candidate.folders.push({ id: newId(), parent: this.folderId(path.posix.dirname(relative)), name: checkName(path.posix.basename(relative)) })
    await this.publish(candidate)
  }

  async move(from: string, to: string, kind: 'doc' | 'folder') {
    if (from === to) return
    const id = this.locations.get(key(from))?.id
    const candidate = structuredClone(this.catalog)
    const entry = (kind === 'doc' ? candidate.notes : candidate.folders).find(item => item.id === id)
    if (!entry) throw new BackendError('NOT_FOUND', '移动目标不存在')
    entry.parent = this.folderId(path.posix.dirname(to))
    entry.name = checkName(path.posix.basename(to))
    await this.publish(candidate)
  }

  async remove(relative: string, title: string, kind: TrashEntry['kind']) {
    const candidate = structuredClone(this.catalog)
    const root = this.locations.get(key(relative))
    if (!root) throw new BackendError('NOT_FOUND', '要删除的项目不存在')
    const folderIds = new Set<string>()
    const noteIds = new Set<string>()
    if (kind === 'doc') noteIds.add(root.id)
    else {
      for (const folder of this.folders()) {
        if (folder === relative || folder.startsWith(relative + '/')) folderIds.add(this.folderId(folder))
      }
      for (const file of this.files(relative)) noteIds.add(file.id)
    }
    candidate.trash.push({
      key: randomUUID(), originalPath: relative, title, kind, deletedAt: Date.now(),
      folders: candidate.folders.filter(item => folderIds.has(item.id)),
      notes: candidate.notes.filter(item => noteIds.has(item.id))
    })
    candidate.folders = candidate.folders.filter(item => !folderIds.has(item.id))
    candidate.notes = candidate.notes.filter(item => !noteIds.has(item.id))
    await this.publish(candidate)
  }

  trash(): TrashEntry[] {
    return this.catalog.trash.map(({ key, originalPath, title, kind, deletedAt }) => ({
      key, originalPath, title, kind, deletedAt
    }))
  }

  async restore(key: string) {
    const candidate = structuredClone(this.catalog)
    const entry = candidate.trash.find(item => item.key === key)
    if (!entry) return false
    for (const note of entry.notes) {
      await stat(await safePath(this.data, this.storageName + '/docs/' + note.id + '.json'))
    }
    candidate.folders.push(...entry.folders)
    candidate.notes.push(...entry.notes)
    candidate.trash = candidate.trash.filter(item => item.key !== key)
    await this.publish(candidate)
    return true
  }

  idForPath(relative: string) { return this.locations.get(key(relative))?.id }

  organizerFolderId(relative: string) {
    const item = this.locations.get(key(relative))
    return item && this.catalog.folders.some(folder => folder.id === item.id) ? item.id : undefined
  }

  organizerFolderPath(id: string) {
    if (!this.catalog.folders.some(folder => folder.id === id)) return undefined
    return [...this.locations.values()].find(item => item.id === id)?.relative
  }

  isLegacyRestored(id: string) { return this.catalog.restoredLegacy.includes(id) }

  async restoreLegacy(base: string, entry: TrashEntry) {
    this.requireFree(entry.originalPath)
    const candidate = structuredClone(this.catalog)
    const used = new Set([
      ...candidate.notes.map(note => note.id),
      ...candidate.trash.flatMap(item => item.notes.map(note => note.id))
    ])
    const records: { id: string; markdown: string }[] = []

    function ensureFolder(relative: string) {
      const segments = relative.split('/')
      let parent = z.enum(rootIds).parse(segments[0]) as string
      for (const segment of segments.slice(1)) {
        const existing = candidate.folders.find(folder => folder.parent === parent && key(folder.name) === key(segment))
        if (existing) parent = existing.id
        else {
          const folder = { id: newId(), parent, name: checkName(segment) }
          candidate.folders.push(folder)
          parent = folder.id
        }
      }
      return parent
    }

    async function copy(source: string, relative: string, kind: TrashEntry['kind']) {
      const filename = await safePath(base, source)
      if (kind === 'folder') {
        ensureFolder(relative)
        for (const child of await readdir(filename, { withFileTypes: true })) {
          if (child.isDirectory()) await copy(source + '/' + child.name, relative + '/' + child.name, 'folder')
          else if (child.isFile() && /\.md$/i.test(child.name)) {
            await copy(source + '/' + child.name, relative + '/' + child.name, 'doc')
          }
        }
        return
      }
      const note = parseNote(await readFile(filename, 'utf8'), relative)
      if (used.has(note.doc.id)) throw new BackendError('CONFLICT', '回收站文档 ID 已存在于工作区')
      used.add(note.doc.id)
      records.push({ id: note.doc.id, markdown: note.content })
      candidate.notes.push({
        id: note.doc.id, parent: ensureFolder(path.posix.dirname(relative)),
        name: checkName(path.posix.basename(relative))
      })
    }

    await copy('content', entry.originalPath, entry.kind)
    catalogPaths(catalogSchema.parse(candidate))
    for (const record of records) await this.writeById(record.id, record.markdown)
    candidate.restoredLegacy.push(entry.key)
    await this.publish(candidate)
  }
}
