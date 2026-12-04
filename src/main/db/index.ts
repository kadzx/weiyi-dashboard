import Database from 'better-sqlite3'
import type { Block, CalendarEvent, DocumentInfo, Link, Milestone, Task } from '../../shared/ipc-channels'
import type { parseNote } from '../parser/markdown'
import { BackendError } from '../storage/files'

type IndexedNote = ReturnType<typeof parseNote>
type DocRow = Omit<DocumentInfo, 'tags'> & { tags: string }
const docColumns = 'id, rel_path AS relPath, title, daily_date AS dailyDate, tags_json AS tags'
const decodeDoc = (row: DocRow): DocumentInfo => ({ ...row, tags: JSON.parse(row.tags) as string[] })
const blockColumns = 'id, doc_id AS docId, block_type AS type, content, line_number AS line'
const taskColumns = "id, doc_id AS docId, 'task' AS type, content, line_number AS line, status, priority, due_date AS dueDate, scheduled_start AS scheduledStart, scheduled_end AS scheduledEnd, repeat_rule AS repeat, remind_before_min AS remindBeforeMin, series_id AS seriesId"
const linkColumns = 'source_doc_id AS sourceDocId, source_block_id AS sourceBlockId, target, link_type AS kind, line_number AS line'

export class IndexDb {
  private readonly db: Database.Database

  constructor(filename: string) {
    this.db = new Database(filename)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY, rel_path TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
        daily_date TEXT, tags_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS blocks (
        id TEXT PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        block_type TEXT NOT NULL, content TEXT NOT NULL, line_number INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS links (
        source_doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        source_block_id TEXT, target TEXT NOT NULL, link_type TEXT NOT NULL, line_number INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_links_source ON links(source_doc_id);
      CREATE INDEX IF NOT EXISTS idx_links_target ON links(link_type, target);
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY REFERENCES blocks(id) ON DELETE CASCADE,
        doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        line_number INTEGER NOT NULL, content TEXT NOT NULL, status TEXT NOT NULL, priority INTEGER NOT NULL,
        due_date TEXT, scheduled_start INTEGER, scheduled_end INTEGER,
        repeat_rule TEXT, remind_before_min INTEGER, series_id TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
      CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, start_time INTEGER, end_time INTEGER, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS milestones (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
      CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(doc_id UNINDEXED, title, body, tags, tokenize='trigram');
    `)
    const taskFields = new Set(this.db.prepare<[], { name: string }>('PRAGMA table_info(tasks)').all().map(field => field.name))
    this.db.transaction(() => {
      if (!taskFields.has('repeat_rule')) this.db.exec('ALTER TABLE tasks ADD COLUMN repeat_rule TEXT')
      if (!taskFields.has('remind_before_min')) this.db.exec('ALTER TABLE tasks ADD COLUMN remind_before_min INTEGER')
      if (!taskFields.has('series_id')) this.db.exec('ALTER TABLE tasks ADD COLUMN series_id TEXT')
      this.db.pragma('user_version = 2')
    })()
  }

  close() { this.db.close() }
  version() { return this.db.prepare<[], { version: string }>('SELECT sqlite_version() AS version').get()!.version }

  documents() {
    return this.db.prepare<[], DocRow>('SELECT ' + docColumns + ' FROM documents ORDER BY rel_path').all().map(decodeDoc)
  }

  document(id: string) {
    const row = this.db.prepare<[string], DocRow>('SELECT ' + docColumns + ' FROM documents WHERE id = ?').get(id)
    if (!row) throw new BackendError('NOT_FOUND', '文档不存在')
    return decodeDoc(row)
  }

  byPath(relPath: string) {
    const row = this.db.prepare<[string], DocRow>('SELECT ' + docColumns + ' FROM documents WHERE rel_path = ?').get(relPath)
    return row && decodeDoc(row)
  }

  relocate(from: string, to: string) {
    const update = this.db.prepare('UPDATE documents SET rel_path = ? WHERE id = ?')
    this.db.transaction(() => {
      for (const doc of this.documents()) {
        if (doc.relPath === from || doc.relPath.startsWith(from + '/')) {
          update.run(to + doc.relPath.slice(from.length), doc.id)
        }
      }
    })()
  }

  clearNotes() {
    this.db.transaction(() => {
      this.db.exec('DELETE FROM documents; DELETE FROM docs_fts;')
    })()
  }

  private remove(id: string) {
    this.db.prepare('DELETE FROM docs_fts WHERE doc_id = ?').run(id)
    this.db.prepare('DELETE FROM documents WHERE id = ?').run(id)
  }

  removePath(relPath: string) {
    const existing = this.byPath(relPath)
    if (existing) this.db.transaction(() => this.remove(existing.id))()
  }

  checkNote(note: IndexedNote, previousPath = note.doc.relPath) {
    const collision = this.db.prepare<[string, string, string], { id: string }>(
      'SELECT id FROM documents WHERE id = ? AND rel_path NOT IN (?, ?)'
    ).get(note.doc.id, note.doc.relPath, previousPath)
    if (collision) throw new BackendError('CONFLICT', '工作区存在重复文档 ID')
    const owner = this.db.prepare<[string, string], { docId: string }>(
      'SELECT doc_id AS docId FROM blocks WHERE id = ? AND doc_id <> ?')
    if (note.blocks.some(block => owner.get(block.id, note.doc.id))) {
      throw new BackendError('CONFLICT', '工作区存在重复块 ID')
    }
  }

  put(note: IndexedNote) {
    this.db.transaction(() => {
      const { doc } = note
      this.checkNote(note)
      const previous = this.byPath(doc.relPath)
      if (previous) this.remove(previous.id)
      this.remove(doc.id)
      this.db.prepare('INSERT INTO documents VALUES (?, ?, ?, ?, ?)').run(doc.id, doc.relPath, doc.title, doc.dailyDate, JSON.stringify(doc.tags))
      const block = this.db.prepare('INSERT INTO blocks VALUES (@id, @docId, @type, @content, @line)')
      const task = this.db.prepare('INSERT INTO tasks VALUES (@id, @docId, @line, @content, @status, @priority, @dueDate, @scheduledStart, @scheduledEnd, @repeat, @remindBeforeMin, @seriesId)')
      const link = this.db.prepare('INSERT INTO links VALUES (@sourceDocId, @sourceBlockId, @target, @kind, @line)')
      for (const entry of note.blocks) block.run(entry)
      for (const entry of note.tasks) task.run(entry)
      for (const entry of note.links) link.run(entry)
      this.db.prepare('INSERT INTO docs_fts VALUES (?, ?, ?, ?)').run(doc.id, doc.title, note.content, doc.tags.join(' '))
    })()
  }

  backlinks(kind: 'doc' | 'block', id: string) {
    const title = kind === 'doc' ? this.document(id).title : id
    const unambiguous = kind === 'doc' && this.documents().filter(doc => doc.title === title).length === 1
    return this.db.prepare<[string, string, string, string, string], Link>(
      'SELECT ' + linkColumns + ' FROM links WHERE (link_type = ? AND target IN (?, ?)) ' +
      "OR (? = 'doc' AND link_type = 'block' AND target IN (SELECT id FROM blocks WHERE doc_id = ?)) " +
      'ORDER BY source_doc_id, line_number'
    ).all(kind, id, unambiguous ? title : id, kind, id)
  }

  search(query: string) {
    if (!query) return this.documents().slice(0, 100)
    const rows = Array.from(query).length >= 3
      ? this.db.prepare<[string], { doc_id: string }>('SELECT doc_id FROM docs_fts WHERE docs_fts MATCH ? ORDER BY rank LIMIT 100')
        .all('"' + query.replaceAll('"', '""') + '"')
      : this.db.prepare<[string, string, string], { doc_id: string }>(
        'SELECT doc_id FROM docs_fts WHERE instr(lower(title), lower(?)) OR instr(lower(body), lower(?)) OR instr(lower(tags), lower(?)) LIMIT 100'
      ).all(query, query, query)
    return rows.map(row => this.document(row.doc_id))
  }

  outgoing(id: string) {
    return this.db.prepare<[string], Link>(
      'SELECT ' + linkColumns + ' FROM links WHERE source_doc_id = ? ORDER BY line_number'
    ).all(id)
  }

  block(id: string) {
    return this.db.prepare<[string], Block>('SELECT ' + blockColumns + ' FROM blocks WHERE id = ?').get(id)
  }

  searchBlocks(query: string) {
    return this.db.prepare<[string, string], Block>(
      'SELECT ' + blockColumns + ' FROM blocks WHERE instr(lower(content), lower(?)) OR instr(id, ?) LIMIT 100'
    ).all(query, query)
  }

  tasks(date?: string, status?: Task['status']) {
    return this.db.prepare<[string | null, string | null, string | null, string | null], Task>(
      'SELECT ' + taskColumns + ' FROM tasks WHERE (? IS NULL OR due_date = ?) AND (? IS NULL OR status = ?) ORDER BY due_date, doc_id, line_number'
    ).all(date ?? null, date ?? null, status ?? null, status ?? null)
  }

  task(id: string) {
    const task = this.db.prepare<[string], Task>('SELECT ' + taskColumns + ' FROM tasks WHERE id = ?').get(id)
    if (!task) throw new BackendError('NOT_FOUND', '任务不存在')
    return task
  }

  indexEvents(values: CalendarEvent[]) {
    this.db.transaction(() => {
      this.db.exec('DELETE FROM events')
      const insert = this.db.prepare('INSERT INTO events VALUES (?, ?, ?, ?)')
      for (const event of values) insert.run(event.id, event.startTime, event.endTime, JSON.stringify(event))
    })()
  }

  events(startTime: number, endTime: number): CalendarEvent[] {
    return this.db.prepare<[number, number], { payload: string }>(
      'SELECT payload FROM events WHERE start_time < ? AND end_time > ? ORDER BY start_time'
    ).all(endTime, startTime).map(row => JSON.parse(row.payload) as CalendarEvent)
  }

  indexMilestones(values: Milestone[]) {
    this.db.transaction(() => {
      this.db.exec('DELETE FROM milestones')
      const insert = this.db.prepare('INSERT INTO milestones VALUES (?, ?)')
      for (const milestone of values) insert.run(milestone.id, JSON.stringify(milestone))
    })()
  }
}
