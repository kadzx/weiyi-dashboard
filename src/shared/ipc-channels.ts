import { z } from 'zod'
import { taskFrequencies, type TaskRepeat } from './utils/taskTiming'
import { archiveInput, mentionInput, organizerAction, type CollectionRow, type LocalGraph, type Mention, type OrganizerData } from './organizer'

const id = z.string().regex(/^\d{14}-[a-z0-9]{7}$/)
const title = z.string().trim().min(1).max(200)
const date = z.iso.date()
const time = z.number().int().nonnegative().max(8640000000000000)
const taskRepeat = z.enum(taskFrequencies)
const taskReminder = z.number().int().min(0).max(1440)
const interval = z.object({ startTime: time, endTime: time })
  .refine(value => value.endTime > value.startTime, '结束时间必须晚于开始时间')
const eventFields = z.object({
  title, isAllDay: z.boolean(), linkedDocId: id.nullable(),
  remindBeforeMin: z.number().int().nonnegative().max(525600), notes: z.string()
})
export const eventInput = z.intersection(interval, eventFields.extend({ id: id.optional() }))
export const eventRecord = z.intersection(interval, eventFields.extend({ id }))
const milestoneFields = z.object({
  title, startDate: date, includeStartDay: z.boolean(), icon: z.string().max(32),
  isPinned: z.boolean(), linkedTag: z.string().nullable(), linkedDocId: id.nullable(),
  remindMilestones: z.boolean()
})
export const milestoneInput = milestoneFields.extend({ id: id.optional() })
export const milestoneRecord = milestoneFields.extend({ id, createdAt: time })
const byId = z.object({ id })
const query = z.object({ query: z.string().trim().max(300) })

export const requests = {
  'workspace:init': z.undefined(),
  'workspace:close-ready': z.object({ token: z.uuid(), saved: z.boolean() }),
  'organizer:get': z.undefined(),
  'organizer:change': organizerAction,
  'organizer:archive': archiveInput,
  'organizer:collection': byId,
  'organizer:mentions': byId,
  'organizer:link-mention': mentionInput,
  'organizer:graph': byId,
  'workspace:backup': z.undefined(),
  'workspace:restore-backup': z.undefined(),
  'workspace:check': z.undefined(),
  'workspace:reindex': z.undefined(),
  'history:list': byId,
  'history:read': byId.extend({ key: z.string() }),
  'history:restore': byId.extend({ key: z.string(), revision: z.string() }),
  'markdown:import-folder': z.object({ folder: z.string() }),
  'markdown:export-folder': z.object({ folder: z.string() }),
  'daily:template': z.undefined(),
  'daily:save-template': z.object({ body: z.string().max(200000) }),
  'daily:carry': z.object({ date }),
  'block:candidates': query,
  'block:bind': z.object({ docId: id, line: z.number().int().positive(), revision: z.string() }),
  'workspace:recent': z.undefined(),
  'workspace:switch': z.object({ recent: z.string().optional() }),
  'folder:create': z.object({ parent: z.string(), name: title }),
  'folder:move': z.object({ path: z.string(), parent: z.string(), name: title }),
  'folder:delete': z.object({ path: z.string(), expectedCount: z.number().int().nonnegative() }),
  'trash:list': z.undefined(),
  'trash:restore': z.object({ key: z.uuid() }),
  'doc:move': byId.extend({ folder: z.string() }),
  'doc:import-markdown': z.object({ folder: z.string() }),
  'doc:export-markdown': byId,
  'doc:preview': byId.extend({ blockId: id.optional() }),
  'doc:open-main': byId.extend({ blockId: id.optional() }),
  'workspace:sqlite-version': z.undefined(),
  'workspace:get-tree': z.undefined(),
  'workspace:get-media-url': z.undefined(),
  'doc:read': byId,
  'doc:save': byId.extend({ content: z.string(), revision: z.string() }),
  'doc:create': z.object({ title, folder: z.string().optional(), dailyDate: date.optional() }),
  'doc:delete': byId,
  'doc:rename': byId.extend({ title }),
  'link:get-backlinks': z.object({ id, kind: z.enum(['doc', 'block']).default('doc') }),
  'search:query': query,
  'search:blocks': query,
  'asset:import-buffer': z.object({ name: z.string(), bytes: z.instanceof(Uint8Array).refine(bytes => bytes.byteLength <= 30 * 1024 * 1024) }),
  'asset:import-file': z.undefined(),
  'todo:list': z.object({ date: date.optional(), status: z.enum(['todo', 'done', 'cancelled']).optional() }),
  'todo:toggle': byId.extend({ done: z.boolean() }),
  'todo:create': z.object({ title: z.string().trim().min(1).max(500).refine(value => !/[\r\n]/.test(value)), date,
    schedule: interval.optional(), repeat: taskRepeat.optional(), remindBeforeMin: taskReminder.optional() }),
  'todo:options': byId.extend({ schedule: interval.optional(), repeat: taskRepeat.nullable(), remindBeforeMin: taskReminder.nullable() }),
  'todo:clear-schedule': byId,
  'todo:postpone-overdue': z.object({ date }),
  'todo:schedule': z.intersection(byId, interval),
  'event:list': interval,
  'event:upsert': eventInput,
  'event:delete': byId,
  'milestone:list': z.undefined(),
  'milestone:upsert': milestoneInput,
  'milestone:delete': byId,
  'milestone:timeline': byId
}

export type CalendarEvent = z.infer<typeof eventRecord>
export type Milestone = z.infer<typeof milestoneRecord>
export interface DocumentInfo {
  id: string
  relPath: string
  title: string
  dailyDate: string | null
  tags: string[]
}
export interface Note extends DocumentInfo { content: string; revision: string }
export interface DocumentTree {
  name: string
  path: string
  folders: DocumentTree[]
  documents: DocumentInfo[]
}
export interface Block {
  id: string
  docId: string
  type: string
  content: string
  line: number
}
export interface Task extends Block {
  status: 'todo' | 'done' | 'cancelled'
  priority: number
  dueDate: string | null
  scheduledStart: number | null
  scheduledEnd: number | null
  repeat: TaskRepeat | null
  remindBeforeMin: number | null
  seriesId: string | null
}
export interface Link {
  sourceDocId: string
  sourceBlockId: string | null
  target: string
  kind: 'doc' | 'block'
  line: number
}
export type MilestoneSummary = Milestone & { days: number; years: number; months: number; remainingDays: number }
export interface TrashEntry {
  key: string
  originalPath: string
  title: string
  kind: 'doc' | 'folder'
  deletedAt: number
}
export interface OpenNoteTarget { id: string; blockId?: string }
export const prepareCloseChannel = 'workspace:prepare-close'
export const openNoteChannel = 'doc:open-in-main'
export interface HistoryEntry { key: string; timestamp: string }
export interface WorkspaceIssue { kind: string; path: string; detail: string }
export interface WorkspaceCheck { documents: number; indexed: number; issues: WorkspaceIssue[]; recovered: string | null }
export interface BlockCandidate extends Block { revision: string; persisted: boolean }

export interface Responses {
  'organizer:get': OrganizerData
  'organizer:change': OrganizerData
  'organizer:archive': { id: string; data: OrganizerData }
  'organizer:collection': CollectionRow[]
  'organizer:mentions': Mention[]
  'organizer:link-mention': Note
  'organizer:graph': LocalGraph
  'workspace:backup': string | null
  'workspace:restore-backup': string | null
  'workspace:check': WorkspaceCheck
  'workspace:reindex': WorkspaceCheck
  'history:list': HistoryEntry[]
  'history:read': string
  'history:restore': Note
  'markdown:import-folder': { notes: number; assets: number } | null
  'markdown:export-folder': string | null
  'daily:template': string
  'daily:save-template': null
  'daily:carry': { count: number; id: string }
  'block:candidates': BlockCandidate[]
  'block:bind': Block
  'workspace:init': { root: string; unavailableRoot?: string }
  'workspace:close-ready': null
  'workspace:recent': string[]
  'workspace:switch': { root: string } | null
  'folder:create': string
  'folder:move': string
  'folder:delete': null
  'trash:list': TrashEntry[]
  'trash:restore': null
  'doc:move': Note
  'doc:import-markdown': Note | null
  'doc:export-markdown': boolean
  'doc:preview': null
  'doc:open-main': null
  'workspace:sqlite-version': string
  'workspace:get-tree': DocumentTree
  'workspace:get-media-url': string
  'doc:read': Note
  'doc:save': Note
  'doc:create': Note
  'doc:delete': null
  'doc:rename': Note
  'link:get-backlinks': Link[]
  'search:query': DocumentInfo[]
  'search:blocks': Block[]
  'asset:import-buffer': string
  'asset:import-file': string | null
  'todo:list': Task[]
  'todo:toggle': Task
  'todo:create': Task
  'todo:options': Task
  'todo:clear-schedule': Task
  'todo:postpone-overdue': number
  'todo:schedule': Task
  'event:list': CalendarEvent[]
  'event:upsert': CalendarEvent
  'event:delete': null
  'milestone:list': MilestoneSummary[]
  'milestone:upsert': MilestoneSummary
  'milestone:delete': null
  'milestone:timeline': DocumentInfo[]
}
export type Channel = keyof Responses
export type Input<C extends Channel> = z.input<(typeof requests)[C]>
export type Validated<C extends Channel> = z.output<(typeof requests)[C]>
export type Reply<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } }
export const fileChangedChannel = 'workspace:file-changed'
export interface DesktopApi {
  invoke<C extends Channel>(channel: C, payload: Input<C>): Promise<Reply<Responses[C]>>
  onFileChanged(listener: (path: string) => void): () => void
  onOpenNote(listener: (target: OpenNoteTarget) => void): () => void
  onPrepareClose(listener: (token: string) => void): () => void
}
