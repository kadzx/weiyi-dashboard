import { onMounted, onUnmounted } from 'vue'
import { useOrganizerStore } from '../stores/organizer.store'
import { useEditorStore } from '../stores/editor.store'
import { useWorkspaceStore } from '../stores/workspace.store'

export function useGlobalShortcuts() {
  const workspaceStore = useWorkspaceStore()
  const organizer = useOrganizerStore()
  const editorStore = useEditorStore()

  function onKeyDown(event: KeyboardEvent) {
    if (workspaceStore.switching || (!event.ctrlKey && !event.metaKey)) return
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

  function onBeforeUnload() {
    void editorStore.flush()
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('beforeunload', onBeforeUnload)
  })

  onUnmounted(() => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('beforeunload', onBeforeUnload)
  })
}
