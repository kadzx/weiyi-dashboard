import { z } from 'zod'

export const organizerId = z.string().regex(/^\d{14}-[a-z0-9]{7}$/)
const docTarget = z.object({ docId: organizerId, blockId: organizerId.optional() })
export const favoriteSchema = docTarget.extend({ savedAt: z.number() })
const inboxSchema = z.object({
  id: organizerId, text: z.string().min(1).max(20000), createdAt: z.number(),
  archivedDocId: organizerId.optional()
})
export const collectionInput = z.object({
  name: z.string().trim().min(1).max(80), kind: z.enum(['notes', 'tasks']),
  folder: z.string().max(600), tag: z.string().trim().max(80), text: z.string().trim().max(100),
  status: z.enum(['all', 'todo', 'done']),
  when: z.enum(['any', 'today', 'week', 'overdue', 'undated'])
})
export const collectionSchema = collectionInput.extend({ id: organizerId, folderId: organizerId.optional() })
export const projectStatus = z.enum(['todo', 'doing', 'done'])
export const projectInput = z.object({
  docId: organizerId, status: projectStatus, priority: z.enum(['normal', 'high', 'low']),
  due: z.iso.date().or(z.literal(''))
})
export const organizerSchema = z.object({
  version: z.literal(1), pinned: z.array(organizerId), favorites: z.array(favoriteSchema),
  inbox: z.array(inboxSchema), collections: z.array(collectionSchema),
  projects: z.array(projectInput)
})
export const organizerAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pin'), docId: organizerId, enabled: z.boolean() }),
  docTarget.extend({ type: z.literal('favorite'), enabled: z.boolean() }),
  z.object({ type: z.literal('capture'), text: z.string().trim().min(1).max(20000) }),
  z.object({ type: z.literal('dismiss'), id: organizerId }),
  z.object({ type: z.literal('save-collection'), value: collectionInput, id: organizerId.optional() }),
  z.object({ type: z.literal('delete-collection'), id: organizerId }),
  z.object({ type: z.literal('save-project'), value: projectInput }),
  z.object({ type: z.literal('delete-project'), docId: organizerId })
])
export const archiveInput = z.object({
  id: organizerId, folder: z.string().max(600), task: z.boolean(), due: z.iso.date().or(z.literal(''))
})
export const mentionInput = z.object({
  targetId: organizerId, sourceId: organizerId, line: z.number().int().positive(), revision: z.string()
})
export type OrganizerData = z.infer<typeof organizerSchema>
export type OrganizerAction = z.infer<typeof organizerAction>
export type CollectionInput = z.infer<typeof collectionInput>
export type Collection = z.infer<typeof collectionSchema>
export type Project = z.infer<typeof projectInput>
export type ArchiveInput = z.infer<typeof archiveInput>
export type MentionInput = z.infer<typeof mentionInput>

export interface CollectionRow { key: string; docId: string; blockId?: string; title: string; path: string; due: string | null; done?: boolean }
export interface Mention { sourceId: string; title: string; path: string; line: number; context: string; revision: string }
export interface Neighbor { docId: string; title: string; path: string; count: number }
export interface LocalGraph { incoming: Neighbor[]; outgoing: Neighbor[] }
