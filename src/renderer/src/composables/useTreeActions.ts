import { computed, ref } from 'vue'
import { useEditorStore } from '../stores/editor.store'
import { useWorkspaceStore } from '../stores/workspace.store'

export type TreeSelection =
  | { kind: 'folder'; path: string; title: string }
  | { kind: 'doc'; path: string; title: string; id: string }
export type TreeAction = 'menu' | 'create-folder' | 'create-note' | 'move' | 'rename' | 'delete'

export function useTreeActions() {
  const workspace = useWorkspaceStore()
  const editor = useEditorStore()
  const selection = ref<TreeSelection>()
  const mode = ref<TreeAction>('menu')
  const name = ref('')
  const parent = ref('')
  const busy = ref(false)
  const error = ref('')
  const expectedCount = ref(0)
  const relative = computed(() => selection.value?.path.replace(/^notebooks\/?/, '') ?? '')

  const folderOptions = computed(() =>
    workspace.notebookFolders.filter(option => {
      if (selection.value?.kind === 'doc') return true
      return (!option.path || !option.path.includes('/')) &&
        option.path !== relative.value && !option.path.startsWith(relative.value + '/')
    }))

  function select(target: TreeSelection) {
    if (busy.value) return
    selection.value = target
    mode.value = 'menu'
    error.value = ''
  }

  function start(action: TreeAction) {
    const item = selection.value
    if (!item) return
    mode.value = action
    error.value = ''
    name.value = action === 'move' || action === 'rename' ? item.title : ''
    const index = relative.value.lastIndexOf('/')
    parent.value = index === -1 ? '' : relative.value.slice(0, index)
    if (action === 'delete' && item.kind === 'folder') expectedCount.value = workspace.countFolder(relative.value)
  }

  function createAtRoot(action: 'create-folder' | 'create-note') {
    select({ kind: 'folder', path: 'notebooks', title: '笔记本' })
    start(action)
  }

  async function confirm() {
    const item = selection.value
    if (!item || busy.value) return
    const value = name.value.trim()
    if (['create-folder', 'create-note', 'rename'].includes(mode.value) && !value) return
    busy.value = true
    error.value = ''
    try {
      let ok = false
      switch (mode.value) {
        case 'create-folder': ok = await workspace.createFolder(relative.value, value); break
        case 'create-note': ok = Boolean(await workspace.createNote(value, relative.value)); break
        case 'move':
          ok = item.kind === 'doc' ? await workspace.moveNote(item.id, parent.value) :
            await workspace.moveFolder(relative.value, parent.value, item.title)
          break
        case 'rename':
          if (item.kind === 'folder') ok = await workspace.moveFolder(relative.value, parent.value, value)
          else ok = await workspace.renameNote(item.id, value)
          break
        case 'delete':
          ok = item.kind === 'doc' ? await workspace.deleteNote(item.id) :
            await workspace.deleteFolder(relative.value, expectedCount.value)
          break
      }
      if (ok) selection.value = undefined
      else error.value = workspace.actionError || editor.errorMessage || '操作未完成'
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '操作失败'
    } finally { busy.value = false }
  }

  return { selection, mode, name, parent, busy, error, relative, folderOptions, expectedCount, select, start, createAtRoot, confirm }
}
