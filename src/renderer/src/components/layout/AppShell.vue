<script setup lang="ts">
import { ref } from 'vue'
import { useOrganizerStore } from '../../stores/organizer.store'
import WorkspaceMaintenance from './WorkspaceMaintenance.vue'
import { useWorkspaceStore, type ActiveView } from '../../stores/workspace.store'

const workspaceStore = useWorkspaceStore()
const showWorkspaces = ref(false)
const organizer = useOrganizerStore()
function toggleWorkspaces() {
  showWorkspaces.value = !showWorkspaces.value
  if (showWorkspaces.value) void workspaceStore.loadRecent()
}

const navItems: { id: ActiveView; label: string }[] = [
  { id: 'today', label: '今日' },
  { id: 'notes', label: '笔记' },
  { id: 'todo', label: '待办' },
  { id: 'calendar', label: '日历' },
  { id: 'milestones', label: '纪念' },
  { id: 'projects', label: '项目' }
]
</script>

<template>
  <div class="h-screen w-screen flex bg-white text-gray-900 overflow-hidden relative" :aria-busy="workspaceStore.switching">
    <nav class="w-16 shrink-0 border-r border-gray-300 bg-gray-100 flex flex-col items-stretch justify-between py-2">
      <div class="flex flex-col gap-1 px-1.5">
        <button
          v-for="item in navItems"
          :key="item.id"
          type="button"
          class="border px-2 py-2 text-xs text-center cursor-pointer"
          :class="
            workspaceStore.activeView === item.id
              ? 'border-gray-700 bg-white font-semibold text-gray-900'
              : 'border-gray-300 bg-gray-50 text-gray-600'
          "
          @click="workspaceStore.setActiveView(item.id)"
        >
          {{ item.label }}
        </button>
      </div>

      <div class="px-1.5 text-[10px] text-gray-500 text-center break-all">
        <button class="border border-gray-300 px-1 py-1 mb-1 text-xs" :aria-expanded="showWorkspaces"
          @click="toggleWorkspaces">工作区</button>
        <div v-if="workspaceStore.sqliteVersion">DB {{ workspaceStore.sqliteVersion }}</div>
        <div v-else>连接中</div>
      </div>
    </nav>

    <main class="flex-1 min-w-0 flex overflow-hidden" :inert="workspaceStore.switching">
      <slot />
    </main>
    <section v-if="showWorkspaces" class="absolute z-20 bottom-2 left-16 w-96 max-w-full max-h-[90vh] overflow-auto border border-gray-300 bg-white p-3 space-y-2 text-xs" aria-label="工作区">
      <div class="flex justify-between"><strong>工作区</strong><button @click="showWorkspaces = false">关闭</button></div>
      <p class="break-all text-gray-600">{{ workspaceStore.workspaceRoot }}</p>
      <button class="border border-gray-300 px-2 py-1" :disabled="workspaceStore.switching"
        @click="workspaceStore.switchWorkspace()">选择文件夹…</button>
      <p v-if="workspaceStore.recent.length > 1" class="font-medium">最近打开</p>
      <button v-for="recent in workspaceStore.recent.filter(root => root !== workspaceStore.workspaceRoot)" :key="recent"
        class="block text-left break-all underline" :disabled="workspaceStore.switching"
        @click="workspaceStore.switchWorkspace(recent)">{{ recent }}</button>
      <p v-if="workspaceStore.switching" role="status">正在保存并切换工作区…</p>
      <WorkspaceMaintenance />
    </section>
    <p v-if="workspaceStore.maintenanceMessage" role="status" class="absolute z-30 right-2 bottom-2 max-w-md border border-gray-300 bg-white p-2 text-xs break-all">
      {{ workspaceStore.maintenanceMessage }} <button class="ml-2" @click="workspaceStore.maintenanceMessage = ''">关闭</button>
    </p>
    <p v-if="organizer.error && !organizer.captureOpen" role="alert" class="absolute z-30 right-2 top-2 max-w-md border border-red-300 bg-white p-2 text-xs text-red-700">
      {{ organizer.error }} <button class="ml-2" @click="organizer.error = ''">关闭</button>
    </p>
    <p v-if="workspaceStore.actionError" role="alert" class="absolute z-30 right-2 bottom-2 border border-red-300 bg-white p-2 text-xs text-red-700">
      {{ workspaceStore.actionError }} <button class="ml-2" @click="workspaceStore.actionError = ''">关闭</button>
    </p>
  </div>
</template>
