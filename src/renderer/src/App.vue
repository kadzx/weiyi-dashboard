<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import AppShell from './components/layout/AppShell.vue'
import QuickCapture from './components/layout/QuickCapture.vue'
import TodayView from './views/TodayView.vue'
import ProjectsView from './views/ProjectsView.vue'
import { useOrganizerStore } from './stores/organizer.store'
import { useGlobalShortcuts } from './composables/useGlobalShortcuts'
import { useMilestoneStore } from './stores/milestone.store'
import { useTodoStore } from './stores/todo.store'
import { useWorkspaceStore } from './stores/workspace.store'
import CalendarView from './views/CalendarView.vue'
import MilestonesView from './views/MilestonesView.vue'
import NotesView from './views/NotesView.vue'
import TodoView from './views/TodoView.vue'

const workspaceStore = useWorkspaceStore()
const organizer = useOrganizerStore()
const todoStore = useTodoStore()
const milestoneStore = useMilestoneStore()

useGlobalShortcuts()

let unsubscribeOpen: (() => void) | null = null
let unsubscribeFiles: (() => void) | null = null
let dayTimer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  unsubscribeFiles = workspaceStore.subscribeFileChanges()
  unsubscribeOpen = workspaceStore.subscribeOpenNote()
  void workspaceStore.bootstrap()
  void organizer.reload()
  dayTimer = setInterval(() => {
    todoStore.refreshToday()
    milestoneStore.refreshToday()
  }, 60000)
})

onUnmounted(() => {
  unsubscribeOpen?.()
  unsubscribeFiles?.()
  unsubscribeFiles = null
  if (dayTimer !== null) {
    clearInterval(dayTimer)
    dayTimer = null
  }
})
</script>

<template>
  <AppShell>
    <div v-if="workspaceStore.error" class="flex-1 flex items-center justify-center p-6 text-sm text-red-700">
      {{ workspaceStore.error }}
    </div>
    <div v-else-if="!workspaceStore.ready" class="flex-1 flex items-center justify-center p-6 text-sm text-gray-500">
      正在初始化工作区与本地索引…
    </div>
    <template v-else>
      <NotesView v-if="workspaceStore.activeView === 'notes'" />
      <TodoView v-else-if="workspaceStore.activeView === 'todo'" />
      <CalendarView v-else-if="workspaceStore.activeView === 'calendar'" />
      <MilestonesView v-else-if="workspaceStore.activeView === 'milestones'" />
      <ProjectsView v-else-if="workspaceStore.activeView === 'projects'" />
      <TodayView v-else />
      <QuickCapture />
    </template>
  </AppShell>
</template>
