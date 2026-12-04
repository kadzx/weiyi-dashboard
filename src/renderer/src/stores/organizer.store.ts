import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { ArchiveInput, CollectionRow, LocalGraph, Mention, OrganizerAction, OrganizerData } from '../../../shared/organizer'
import { organizerApi } from '../api/organizer.api'
import { docApi } from '../api/doc.api'
import { useEditorStore } from './editor.store'
import { useTodoStore } from './todo.store'
import { useWorkspaceStore } from './workspace.store'

export const useOrganizerStore = defineStore('organizer', () => {
  const data = ref<OrganizerData>({ version: 1, pinned: [], favorites: [], inbox: [], collections: [], projects: [] })
  const captureOpen = ref(false)
  const busy = ref(false)
  const error = ref('')
  const inbox = computed(() => data.value.inbox.filter(item => !item.archivedDocId))

  function report(cause: unknown) {
    error.value = cause instanceof Error ? cause.message : '整理操作失败'
  }

  async function reload() {
    try { data.value = await organizerApi.state() }
    catch (cause) { report(cause) }
  }

  async function change(action: OrganizerAction) {
    if (busy.value) return false
    busy.value = true
    error.value = ''
    try { data.value = await organizerApi.change(action); return true }
    catch (cause) { report(cause); return false }
    finally { busy.value = false }
  }

  function togglePin(docId: string) {
    return change({ type: 'pin', docId, enabled: !data.value.pinned.includes(docId) })
  }

  function favorite(docId: string, blockId?: string) {
    return data.value.favorites.some(item => item.docId === docId && item.blockId === blockId)
  }

  function toggleFavorite(docId: string, blockId?: string) {
    return change({ type: 'favorite', docId, blockId, enabled: !favorite(docId, blockId) })
  }

  async function archive(input: ArchiveInput) {
    if (busy.value) return false
    busy.value = true
    error.value = ''
    try {
      const response = await organizerApi.archive(input)
      data.value = response.data
      await Promise.all([useWorkspaceStore().refreshTree(), useTodoStore().loadTasks()])
      return true
    } catch (cause) { report(cause); return false }
    finally { busy.value = false }
  }

  async function open(docId: string, blockId?: string, preview = false) {
    try {
      if (preview) await docApi.preview(docId, blockId)
      else await useEditorStore().openReferenceTab(docId, blockId)
    } catch (cause) { report(cause) }
  }

  const graph = ref<LocalGraph | null>(null)
  const mentions = ref<Mention[]>([])
  const relationsBusy = ref(false)
  let request = 0

  async function loadRelations(id: string) {
    const serial = ++request
    mentions.value = []
    graph.value = null
    relationsBusy.value = true
    try {
      const [related, found] = await Promise.all([organizerApi.graph(id), organizerApi.mentions(id)])
      if (serial === request) { graph.value = related; mentions.value = found }
    } catch (cause) {
      if (serial === request) report(cause)
    } finally { if (serial === request) relationsBusy.value = false }
  }

  async function link(id: string, hit: Mention) {
    if (busy.value) return
    busy.value = true
    error.value = ''
    try {
      if (!(await useEditorStore().flush())) return
      await organizerApi.linkMention({ targetId: id, sourceId: hit.sourceId, line: hit.line, revision: hit.revision })
      if (useEditorStore().activeDoc?.id === id) {
        await Promise.all([loadRelations(id), useEditorStore().refreshBacklinks()])
      }
    } catch (cause) { report(cause) }
    finally { busy.value = false }
  }

  function collectionRows(id: string): Promise<CollectionRow[]> {
    return organizerApi.rows(id)
  }

  return { data, captureOpen, busy, error, inbox, graph, mentions, relationsBusy,
    reload, change, togglePin, favorite, toggleFavorite, archive, open, loadRelations, link, collectionRows }
})
