import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { DocumentInfo, DocumentTree, TrashEntry, WorkspaceCheck } from '../../../shared/ipc-channels'
import { localDate } from '../../../shared/utils/dates'
import { docApi } from '../api/doc.api'
import { workspaceApi } from '../api/workspace.api'
import { ApiError, onOpenNote, onWorkspaceFileChanged } from '../api/ipc'
import { useCalendarStore } from './calendar.store'
import { useEditorStore } from './editor.store'
import { useMilestoneStore } from './milestone.store'
import { useTodoStore } from './todo.store'

export type ActiveView = 'today' | 'notes' | 'todo' | 'calendar' | 'milestones' | 'projects'

function flattenTree(node: DocumentTree | null): DocumentInfo[] {
  if (!node) return []
  const docs = [...node.documents]
  for (const folder of node.folders) {
    docs.push(...flattenTree(folder))
  }
  return docs
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const ready = ref(false)
  const workspaceRoot = ref('')
  const unavailableRoot = ref('')
  const sqliteVersion = ref('')
  const mediaBaseUrl = ref('')
  const tree = ref<DocumentTree | null>(null)
  const activeView = ref<ActiveView>('notes')
  const leftSidebarOpen = ref(true)
  const rightSidebarOpen = ref(true)
  const searchQuery = ref('')
  const searchResults = ref<DocumentInfo[]>([])
  const searching = ref(false)
  const error = ref<string | null>(null)
  const actionError = ref('')
  const switching = ref(false)
  const recent = ref<string[]>([])
  const trash = ref<TrashEntry[]>([])
  const maintenanceBusy = ref(false)
  const maintenanceReport = ref<WorkspaceCheck | null>(null)
  const maintenanceMessage = ref('')
  const dailyTemplate = ref('')

  const notebookFolders = computed(() => {
    const options: { path: string; label: string }[] = [{ path: '', label: '笔记本根目录' }]
    function visit(node: DocumentTree) {
      if (node.path.startsWith('notebooks/')) {
        const path = node.path.slice('notebooks/'.length)
        if (path.split('/').length <= 2) options.push({ path, label: path })
      }
      node.folders.forEach(visit)
    }
    if (tree.value) visit(tree.value)
    return options
  })

  const allDocuments = computed<DocumentInfo[]>(() => flattenTree(tree.value))

  const docById = computed<Map<string, DocumentInfo>>(() => {
    const map = new Map<string, DocumentInfo>()
    for (const doc of allDocuments.value) map.set(doc.id, doc)
    return map
  })


  function resolveWikiTarget(target: string) {
    const direct = docById.value.get(target)
    if (direct) return direct
    const candidates = allDocuments.value.filter(doc => doc.title === target)
    return candidates.length === 1 ? candidates[0] : undefined
  }

  async function switchWorkspace(selected?: string) {
    if (switching.value || useEditorStore().restoring || useEditorStore().windowClosing) return
    switching.value = true
    actionError.value = ''
    try {
      if (!(await useEditorStore().flush())) throw new Error('笔记保存失败，请先处理保存错误再切换工作区')
      await workspaceApi.switchFolder(selected)
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '切换工作区失败'
    } finally { switching.value = false }
  }

  async function loadRecent() {
    try { recent.value = await workspaceApi.recent() }
    catch (error) { actionError.value = error instanceof Error ? error.message : '无法读取最近工作区' }
  }

  async function runTreeAction(action: () => Promise<void>) {
    const editor = useEditorStore()
    actionError.value = ''
    try {
      if (!(await editor.flush())) throw new Error('请先处理笔记保存错误')
      await action()
      await Promise.all([refreshTree(), useTodoStore().loadTasks()])
      const id = editor.activeDoc?.id
      if (id) {
        if (docById.value.has(id)) await editor.syncIfActiveDocMutated(id)
        else editor.clearActiveDoc()
      }
      return true
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '操作失败'
      return false
    }
  }

  async function loadTrash() {
    try { trash.value = await workspaceApi.trash() }
    catch (error) { actionError.value = error instanceof Error ? error.message : '无法读取回收站' }
  }

  function countFolder(relative: string) {
    return allDocuments.value.filter(doc => doc.relPath.startsWith('notebooks/' + relative + '/')).length
  }

  const createFolder = (parent: string, name: string) =>
    runTreeAction(async () => { await workspaceApi.createFolder(parent, name) })
  const moveFolder = (path: string, parent: string, name: string) =>
    runTreeAction(async () => { await workspaceApi.moveFolder(path, parent, name) })
  const renameNote = (id: string, title: string) =>
    runTreeAction(async () => { await docApi.rename(id, title) })
  const moveNote = (id: string, folder: string) =>
    runTreeAction(async () => { await workspaceApi.moveNote(id, folder) })
  const deleteFolder = (path: string, count: number) =>
    runTreeAction(async () => { await workspaceApi.deleteFolder(path, count); await loadTrash() })
  const restore = (key: string) =>
    runTreeAction(async () => { await workspaceApi.restore(key); await loadTrash() })

  async function refreshTree() {
    tree.value = await docApi.getTree()
  }

  async function bootstrap() {
    error.value = null
    try {
      const [initInfo, version, mediaUrl, docTree] = await Promise.all([
        docApi.initWorkspace(),
        docApi.getSqliteVersion(),
        docApi.getMediaUrl(),
        docApi.getTree()
      ])
      workspaceRoot.value = initInfo.root
      unavailableRoot.value = initInfo.unavailableRoot ?? ''
      sqliteVersion.value = version
      mediaBaseUrl.value = mediaUrl
      tree.value = docTree
      ready.value = true

      const milestoneStore = useMilestoneStore()
      const todoStore = useTodoStore()
      await Promise.all([milestoneStore.loadMilestones(), todoStore.loadTasks()])

      const editorStore = useEditorStore()
      if (!editorStore.activeDoc && allDocuments.value.length > 0) {
        const today = localDate()
        const todayDoc = allDocuments.value.find(doc => doc.dailyDate === today)
        await editorStore.openDocument((todayDoc ?? allDocuments.value[0]).id)
      }
    } catch (err) {
      error.value = err instanceof ApiError || err instanceof Error ? err.message : '初始化工作区失败'
    }
  }

  async function setActiveView(view: ActiveView) {
    if (activeView.value === view) return
    const editorStore = useEditorStore()
    if (!editorStore.restoring && await editorStore.flush()) activeView.value = view
  }

  function toggleRightSidebar() {
    rightSidebarOpen.value = !rightSidebarOpen.value
  }

  async function search(query: string) {
    searchQuery.value = query
    const trimmed = query.trim()
    if (!trimmed) {
      searchResults.value = []
      return
    }
    searching.value = true
    try {
      searchResults.value = await docApi.searchDocs(trimmed)
    } catch (err) {
      error.value = err instanceof Error ? err.message : '搜索失败'
    } finally {
      searching.value = false
    }
  }

  async function openDailyNote(date = localDate()) {
    error.value = null
    const editorStore = useEditorStore()
    if (!(await editorStore.flush())) return null
    const note = await docApi.create({ title: date, dailyDate: date })
    await refreshTree()
    await editorStore.openDocument(note.id)
    activeView.value = 'notes'
  }

  async function maintenance(action: () => Promise<void>) {
    if (maintenanceBusy.value) return
    maintenanceBusy.value = true
    maintenanceMessage.value = ''
    actionError.value = ''
    try { await action() }
    catch (error) { actionError.value = error instanceof Error ? error.message : '工作区操作失败' }
    finally { maintenanceBusy.value = false }
  }

  function checkWorkspace(rebuild = false) {
    return maintenance(async () => {
      if (rebuild && !(await useEditorStore().flush())) throw new Error('请先处理笔记保存错误')
      maintenanceReport.value = rebuild ? await workspaceApi.reindex() : await workspaceApi.check()
      if (rebuild) await Promise.all([refreshTree(), useTodoStore().loadTasks()])
    })
  }

  function backupWorkspace() {
    return maintenance(async () => {
      if (!(await useEditorStore().flush())) throw new Error('请先处理笔记保存错误')
      const destination = await workspaceApi.backup()
      if (destination) maintenanceMessage.value = '备份已保存到 ' + destination
    })
  }

  function restoreWorkspaceBackup() {
    return maintenance(async () => {
      const destination = await workspaceApi.restoreBackup()
      if (destination) maintenanceMessage.value = '恢复目录已创建，可通过「打开工作区文件夹」打开：' + destination
    })
  }

  function transferMarkdown(folder: string, exporting: boolean) {
    return maintenance(async () => {
      if (!(await useEditorStore().flush())) throw new Error('请先处理笔记保存错误')
      if (exporting) {
        const destination = await workspaceApi.exportFolder(folder)
        if (destination) maintenanceMessage.value = 'Markdown 和附件已导出到 ' + destination
      } else {
        const result = await workspaceApi.importFolder(folder)
        if (result) {
          await Promise.all([refreshTree(), useTodoStore().loadTasks()])
          maintenanceMessage.value = '已导入 ' + result.notes + ' 篇笔记和 ' + result.assets + ' 个附件'
        }
      }
    })
  }

  function loadDailyTemplate() {
    return maintenance(async () => { dailyTemplate.value = await workspaceApi.dailyTemplate() })
  }

  function saveDailyTemplate() {
    return maintenance(async () => {
      await workspaceApi.saveDailyTemplate(dailyTemplate.value)
      maintenanceMessage.value = '模板已保存，适用于新日记'
    })
  }

  function carryYesterday() {
    return maintenance(async () => {
      const editor = useEditorStore()
      if (!(await editor.flush())) throw new Error('请先处理笔记保存错误')
      const result = await workspaceApi.carryDaily(localDate())
      await Promise.all([refreshTree(), useTodoStore().loadTasks()])
      if (editor.activeDoc?.id === result.id) await editor.reloadActiveFromDisk()
      else await editor.openDocument(result.id)
      maintenanceMessage.value = result.count ? '转入 ' + result.count + ' 条未完成任务' : '昨天没有可以转入的新任务'
    })
  }

  async function importMarkdown(folder = '') {
    actionError.value = ''
    const editor = useEditorStore()
    try {
      if (!(await editor.flush())) throw new Error('请先处理笔记保存错误')
      const note = await docApi.importMarkdown(folder)
      if (!note) return false
      await refreshTree()
      await editor.openDocument(note.id)
      return true
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '导入 Markdown 失败'
      return false
    }
  }

  async function createNote(title: string, folder?: string) {
    error.value = null
    const trimmed = title.trim()
    if (!trimmed) return null
    const editorStore = useEditorStore()
    if (!(await editorStore.flush())) return null
    const note = await docApi.create({ title: trimmed, folder: folder || undefined })
    await refreshTree()
    await editorStore.openDocument(note.id)
    activeView.value = 'notes'
    return note
  }

  async function deleteNote(id: string) {
    return runTreeAction(async () => { await docApi.remove(id); await loadTrash() })
  }

  function subscribeFileChanges(): () => void {
    return onWorkspaceFileChanged(relPath => {
      if (relPath === 'events.json') {
        void useCalendarStore().loadEvents()
        return
      }
      if (relPath === 'milestones.json') {
        void useMilestoneStore().loadMilestones()
        return
      }
      if (relPath === 'notebooks' || relPath.startsWith('notebooks/') || relPath.startsWith('daily/')) {
        void refreshTree().catch(err => { actionError.value = err instanceof Error ? err.message : '刷新目录失败' })
        void useTodoStore().loadTasks()
        void useEditorStore().handleExternalFileChange(relPath)
      }
    })
  }

  function subscribeOpenNote() {
    return onOpenNote(({ id, blockId }) => { void useEditorStore().openReferenceTab(id, blockId) })
  }

  return {
    ready,
    switching,
    recent,
    trash,
    notebookFolders,
    actionError,
    loadRecent,
    switchWorkspace,
    createFolder,
    moveFolder,
    moveNote,
    renameNote,
    deleteFolder,
    loadTrash,
    restore,
    countFolder,
    resolveWikiTarget,
    subscribeOpenNote,
    workspaceRoot,
    unavailableRoot,
    sqliteVersion,
    mediaBaseUrl,
    tree,
    activeView,
    leftSidebarOpen,
    rightSidebarOpen,
    searchQuery,
    searchResults,
    searching,
    error,
    allDocuments,
    docById,
    bootstrap,
    refreshTree,
    setActiveView,
    toggleRightSidebar,
    search,
    openDailyNote,
    createNote,
    importMarkdown,
    maintenanceBusy,
    maintenanceReport,
    maintenanceMessage,
    dailyTemplate,
    checkWorkspace,
    backupWorkspace,
    restoreWorkspaceBackup,
    transferMarkdown,
    loadDailyTemplate,
    saveDailyTemplate,
    carryYesterday,
    deleteNote,
    subscribeFileChanges
  }
})
