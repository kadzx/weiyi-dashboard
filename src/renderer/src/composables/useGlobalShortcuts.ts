import { onMounted, onUnmounted } from 'vue'
import { callApi, onPrepareClose } from '../api/ipc'
import { useOrganizerStore } from '../stores/organizer.store'
import { useEditorStore } from '../stores/editor.store'
import { useWorkspaceStore } from '../stores/workspace.store'

export function useGlobalShortcuts() {
  const workspaceStore = useWorkspaceStore()
  const organizer = useOrganizerStore()
  const editorStore = useEditorStore()
  let unsubscribeClose: (() => void) | undefined

  function onKeyDown(event: KeyboardEvent) {
    if (workspaceStore.switching || editorStore.windowClosing || (!event.ctrlKey && !event.metaKey)) return
    const key = event.key.toLowerCase()
    if (key === 'n' && event.shiftKey && workspaceStore.ready) {
      event.preventDefault()
      organizer.captureOpen = true
      return
    }
    if (key === 'tab' && workspaceStore.activeView === 'notes') {
      event.preventDefault()
      void editorStore.cycleTabs(event.shiftKey ? -1 : 1)
      return
    }
    if (key === 'w' && workspaceStore.activeView === 'notes' && editorStore.activeDoc) {
      event.preventDefault()
      void editorStore.closeTab(editorStore.activeDoc.id)
      return
    }
    if (key === 't' && event.shiftKey && workspaceStore.ready) {
      event.preventDefault()
      void editorStore.reopenTab()
      return
    }
    if (key === 's') {
      event.preventDefault()
      void editorStore.flush()
      return
    }
    if (key === '1') {
      event.preventDefault()
      void workspaceStore.setActiveView('notes')
    } else if (key === '2') {
      event.preventDefault()
      void workspaceStore.setActiveView('todo')
    } else if (key === '3') {
      event.preventDefault()
      void workspaceStore.setActiveView('calendar')
    } else if (key === '4') {
      event.preventDefault()
      void workspaceStore.setActiveView('milestones')
    }
  }

  async function prepareClose(token: string) {
    editorStore.windowClosing = true
    let accepted = false
    try {
      const saved = await editorStore.flush()
      await callApi('workspace:close-ready', { token, saved })
      accepted = saved
    } catch (error) {
      editorStore.setError(error instanceof Error ? error.message : '关闭前保存失败')
    } finally { if (!accepted) editorStore.windowClosing = false }
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown)
    unsubscribeClose = onPrepareClose(token => { void prepareClose(token) })
  })

  onUnmounted(() => {
    window.removeEventListener('keydown', onKeyDown)
    unsubscribeClose?.()
  })
}
