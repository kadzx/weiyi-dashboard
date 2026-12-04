import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Block, Link, Note } from '../../../shared/ipc-channels'
import { historyApi } from '../api/history.api'
import { docApi } from '../api/doc.api'
import { ApiError } from '../api/ipc'
import {
  splitFrontmatter,
  updateFrontmatterTags,
  type OutlineItem
} from '../editor/markdownCodec'
import { useMilestoneStore } from './milestone.store'
import { useTodoStore } from './todo.store'
import { useWorkspaceStore } from './workspace.store'

export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict'

export interface BacklinkEntry {
  link: Link
  sourceTitle: string
  sourceRelPath: string
  contextLine: string
}

export const useEditorStore = defineStore('editor', () => {
  const activeDoc = ref<Note | null>(null)
  const frontmatterRaw = ref('')
  const bodyMarkdown = ref('')
  const editorVersion = ref(0)
  const saveStatus = ref<SaveStatus>('idle')
  const errorMessage = ref<string | null>(null)
  const externalChangePending = ref(false)
  const backlinks = ref<BacklinkEntry[]>([])
  const outline = ref<OutlineItem[]>([])
  const blockCache = ref<Record<string, Block>>({})
  const loading = ref(false)
  const restoring = ref(false)
  const windowClosing = ref(false)
  const tabs = ref<string[]>([])
  const blockFocus = ref<{ id: string; sequence: number } | null>(null)
  let focusSequence = 0
  let closedTabs: string[] = []
  let navigation: Promise<unknown> = Promise.resolve()

  let saving: Promise<boolean> | null = null
  let saveTimer: ReturnType<typeof setTimeout> | null = null

  function cancelSaveTimer() {
    if (saveTimer !== null) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
  }

  function applyLoadedNote(note: Note) {
    const { frontmatter, body } = splitFrontmatter(note.content)
    activeDoc.value = note
    frontmatterRaw.value = frontmatter
    bodyMarkdown.value = body
    saveStatus.value = 'idle'
    errorMessage.value = null
    externalChangePending.value = false
    editorVersion.value++
  }

  function clearActiveDoc() {
    cancelSaveTimer()
    const id = activeDoc.value?.id
    if (id) tabs.value = tabs.value.filter(tab => tab !== id)
    blockFocus.value = null
    activeDoc.value = null
    frontmatterRaw.value = ''
    bodyMarkdown.value = ''
    saveStatus.value = 'idle'
    errorMessage.value = null
    externalChangePending.value = false
    backlinks.value = []
    outline.value = []
    editorVersion.value++
  }

  function setOutline(items: OutlineItem[]) {
    outline.value = items
  }

  function setError(message: string | null) {
    errorMessage.value = message
  }

  async function refreshBacklinks() {
    const doc = activeDoc.value
    if (!doc) {
      backlinks.value = []
      return
    }
    try {
      const links = await docApi.getBacklinks(doc.id, 'doc')
      const workspaceStore = useWorkspaceStore()
      const uniqueSourceIds = Array.from(new Set(links.map(item => item.sourceDocId))).slice(0, 30)
      const sourceLinesMap = new Map<string, string[]>()

      await Promise.all(
        uniqueSourceIds.map(async sourceId => {
          try {
            const sourceNote = await docApi.read(sourceId)
            sourceLinesMap.set(sourceId, sourceNote.content.split(/\r?\n/))
          } catch {
            // Source note might have been removed concurrently
          }
        })
      )

      if (activeDoc.value?.id !== doc.id || activeDoc.value.revision !== doc.revision) return
      backlinks.value = links.map(link => {
        const info = workspaceStore.docById.get(link.sourceDocId)
        const lines = sourceLinesMap.get(link.sourceDocId)
        const rawLine = lines?.[link.line - 1]?.trim() ?? ''
        return {
          link,
          sourceTitle: info?.title ?? link.sourceDocId,
          sourceRelPath: info?.relPath ?? '',
          contextLine: rawLine
        }
      })
    } catch {
      if (activeDoc.value?.id === doc.id) backlinks.value = []
    }
  }

  function navigate<T>(action: () => Promise<T>) {
    const pending = navigation.then(action)
    navigation = pending.catch(() => undefined)
    return pending
  }

  async function loadDocument(id: string, blockId?: string) {
    if (restoring.value || windowClosing.value) return false
    if (activeDoc.value?.id === id && saveStatus.value !== 'conflict') {
      if (blockId) blockFocus.value = { id: blockId, sequence: ++focusSequence }
      if (!tabs.value.includes(id)) tabs.value.push(id)
      return true
    }
    loading.value = true
    try {
      if (!(await flush())) return false
      const note = await docApi.read(id)
      applyLoadedNote(note)
      if (!tabs.value.includes(id)) tabs.value.push(id)
      blockFocus.value = blockId ? { id: blockId, sequence: ++focusSequence } : null
      void refreshBacklinks()
      return true
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : '读取文档失败'
      return false
    } finally { loading.value = false }
  }

  function openDocument(id: string, blockId?: string) {
    return navigate(() => loadDocument(id, blockId))
  }

  async function openReferenceTab(id: string, blockId?: string) {
    if (await openDocument(id, blockId)) useWorkspaceStore().activeView = 'notes'
  }

  function closeTab(id: string) {
    return navigate(async () => {
      const index = tabs.value.indexOf(id)
      if (index < 0 || restoring.value) return
      if (activeDoc.value?.id === id) {
        const next = tabs.value[index + 1] ?? tabs.value[index - 1]
        if (next) {
          if (!(await loadDocument(next))) return
        } else {
          loading.value = true
          try {
            if (!(await flush())) return
            clearActiveDoc()
          } finally { loading.value = false }
        }
      }
      tabs.value = tabs.value.filter(item => item !== id)
      closedTabs = [id, ...closedTabs.filter(item => item !== id)].slice(0, 30)
    })
  }

  function cycleTabs(step: number) {
    const index = tabs.value.indexOf(activeDoc.value?.id ?? '')
    if (index < 0 || tabs.value.length < 2) return
    const target = (index + step + tabs.value.length) % tabs.value.length
    return openReferenceTab(tabs.value[target])
  }

  async function reopenTab() {
    const id = closedTabs.shift()
    if (id) await openReferenceTab(id)
  }

  async function restoreHistoryVersion(id: string, key: string) {
    if (restoring.value || loading.value || activeDoc.value?.id !== id) return false
    restoring.value = true
    try {
      if (!(await flush()) || activeDoc.value?.id !== id) return false
      const note = await historyApi.restore(id, key, activeDoc.value.revision)
      blockCache.value = Object.fromEntries(Object.entries(blockCache.value).filter(([, block]) => block.docId !== id))
      if (activeDoc.value?.id === id) applyLoadedNote(note)
      await Promise.all([useWorkspaceStore().refreshTree(), useTodoStore().loadTasks(), refreshBacklinks()])
      return true
    } finally { restoring.value = false }
  }

  async function exportMarkdown() {
    const note = activeDoc.value
    if (!note || !(await flush())) return
    try { await docApi.exportMarkdown(note.id) }
    catch (error) { setError(error instanceof Error ? error.message : '导出 Markdown 失败') }
  }

  async function previewBlock(block: Block) {
    try { await docApi.preview(block.docId, block.id) }
    catch (error) { setError(error instanceof Error ? error.message : '无法打开块预览') }
  }

  async function followReference(target: string, preview = false) {
    const workspace = useWorkspaceStore()
    const match = workspace.resolveWikiTarget(target)
    if (!match) {
      const ambiguous = workspace.allDocuments.filter(doc => doc.title === target).length > 1
      setError(ambiguous ? '存在多篇同名笔记，请重新插入引用并按路径选择目标' : '引用目标不存在，可能已移入回收站')
      return
    }
    if (!preview) { await openReferenceTab(match.id); return }
    try { await docApi.preview(match.id) }
    catch (error) { setError(error instanceof Error ? error.message : '无法打开预览') }
  }

  async function loadPreview(id: string) {
    try {
      const [note, mediaUrl] = await Promise.all([docApi.read(id), docApi.getMediaUrl()])
      useWorkspaceStore().mediaBaseUrl = mediaUrl
      applyLoadedNote(note)
    } catch (error) { setError(error instanceof Error ? error.message : '无法读取预览') }
  }

  async function openPreviewInMain(blockId?: string) {
    if (!activeDoc.value) return
    try { await docApi.openInMain(activeDoc.value.id, blockId) }
    catch (error) { setError(error instanceof Error ? error.message : '无法在主窗口打开') }
  }

  function updateBodyFromEditor(newBody: string) {
    if (!activeDoc.value || restoring.value || windowClosing.value) return
    if (newBody === bodyMarkdown.value && saveStatus.value !== 'dirty') return
    bodyMarkdown.value = newBody
    saveStatus.value = 'dirty'
    errorMessage.value = null
    cancelSaveTimer()
    saveTimer = setTimeout(() => {
      void flush()
    }, 500)
  }

  async function flush(): Promise<boolean> {
    cancelSaveTimer()
    while (saving) {
      if (!(await saving)) return false
    }
    if (saveStatus.value !== 'dirty' && saveStatus.value !== 'error') {
      return saveStatus.value !== 'conflict'
    }
    saving = saveDraft().finally(() => { saving = null })
    if (!(await saving)) return false
    return (saveStatus.value as SaveStatus) !== 'dirty' || flush()
  }

  async function saveDraft(): Promise<boolean> {
    const doc = activeDoc.value
    if (!doc) return true
    if (saveStatus.value !== 'dirty' && saveStatus.value !== 'error') {
      return saveStatus.value !== 'conflict'
    }

    saveStatus.value = 'saving'
    errorMessage.value = null
    const draft = bodyMarkdown.value
    const fullContent = frontmatterRaw.value + draft
    try {
      const saved = await docApi.save(doc.id, fullContent, doc.revision)
      const split = splitFrontmatter(saved.content)
      activeDoc.value = saved
      frontmatterRaw.value = split.frontmatter
      saveStatus.value = bodyMarkdown.value === draft ? 'saved' : 'dirty'
      externalChangePending.value = false
      void Promise.all([
        useWorkspaceStore().refreshTree(),
        useTodoStore().loadTasks(),
        refreshBacklinks()
      ])
      return true
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONFLICT') {
        saveStatus.value = 'conflict'
        externalChangePending.value = true
        errorMessage.value = '磁盘文件已在外部更新，请重载或覆盖保存'
      } else {
        saveStatus.value = 'error'
        errorMessage.value = err instanceof Error ? err.message : '保存失败'
      }
      return false
    }
  }

  async function reloadActiveFromDisk() {
    const doc = activeDoc.value
    if (!doc) return
    cancelSaveTimer()
    loading.value = true
    try {
      const fresh = await docApi.read(doc.id)
      applyLoadedNote(fresh)
      await refreshBacklinks()
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : '重载文档失败'
    } finally {
      loading.value = false
    }
  }

  async function forceSaveOverConflict() {
    const doc = activeDoc.value
    if (!doc) return
    cancelSaveTimer()
    saveStatus.value = 'saving'
    try {
      const latest = await docApi.read(doc.id)
      const saved = await docApi.save(doc.id, frontmatterRaw.value + bodyMarkdown.value, latest.revision)
      const split = splitFrontmatter(saved.content)
      activeDoc.value = saved
      frontmatterRaw.value = split.frontmatter
      saveStatus.value = 'saved'
      externalChangePending.value = false
      errorMessage.value = null
      await Promise.all([useWorkspaceStore().refreshTree(), useTodoStore().loadTasks(), refreshBacklinks()])
    } catch (err) {
      saveStatus.value = 'error'
      errorMessage.value = err instanceof Error ? err.message : '覆盖保存失败'
    }
  }

  async function renameActiveDoc(newTitle: string) {
    if (restoring.value) return
    const doc = activeDoc.value
    const trimmed = newTitle.trim()
    if (!doc || !trimmed || trimmed === doc.title) return
    const flushed = await flush()
    if (!flushed) return
    try {
      const renamed = await docApi.rename(doc.id, trimmed)
      applyLoadedNote(renamed)
      await Promise.all([useWorkspaceStore().refreshTree(), refreshBacklinks()])
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : '重命名失败'
    }
  }

  async function updateTags(tags: string[]) {
    if (restoring.value) return
    const doc = activeDoc.value
    if (!doc) return
    frontmatterRaw.value = updateFrontmatterTags(frontmatterRaw.value, tags)
    saveStatus.value = 'dirty'
    const ok = await flush()
    if (ok) {
      const milestoneStore = useMilestoneStore()
      if (milestoneStore.selectedId) {
        await milestoneStore.selectMilestone(milestoneStore.selectedId)
      }
    }
  }

  async function resolveBlock(blockId: string): Promise<Block | null> {
    if (blockCache.value[blockId]) return blockCache.value[blockId]
    try {
      const matches = await docApi.searchBlocks(blockId)
      const exact = matches.find(item => item.id === blockId) ?? null
      if (exact) {
        blockCache.value = { ...blockCache.value, [blockId]: exact }
      }
      return exact
    } catch {
      return null
    }
  }

  async function syncIfActiveDocMutated(docId?: string) {
    const doc = activeDoc.value
    if (!doc) return
    if (docId && doc.id !== docId) return
    if (saveStatus.value === 'dirty' || saveStatus.value === 'saving') return
    await reloadActiveFromDisk()
  }

  async function handleExternalFileChange(relPath: string) {
    if (restoring.value) return
    const doc = activeDoc.value
    if (!doc || doc.relPath !== relPath) return
    if (saveStatus.value === 'dirty' || saveStatus.value === 'saving') {
      externalChangePending.value = true
      return
    }
    await reloadActiveFromDisk()
  }

  return {
    activeDoc,
    frontmatterRaw,
    bodyMarkdown,
    editorVersion,
    saveStatus,
    errorMessage,
    externalChangePending,
    backlinks,
    outline,
    blockCache,
    loading,
    restoring,
    windowClosing,
    restoreHistoryVersion,
    clearActiveDoc,
    setOutline,
    setError,
    refreshBacklinks,
    openDocument,
    openReferenceTab,
    closeTab,
    cycleTabs,
    reopenTab,
    tabs,
    blockFocus,
    followReference,
    previewBlock,
    exportMarkdown,
    loadPreview,
    openPreviewInMain,
    updateBodyFromEditor,
    flush,
    reloadActiveFromDisk,
    forceSaveOverConflict,
    renameActiveDoc,
    updateTags,
    resolveBlock,
    syncIfActiveDocMutated,
    handleExternalFileChange
  }
})
