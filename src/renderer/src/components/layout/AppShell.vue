<script setup lang="ts">
import { computed } from 'vue'
import { useOrganizerStore } from '../../stores/organizer.store'
import { useWorkspaceStore, type ActiveView } from '../../stores/workspace.store'
import AppTitleBar from './AppTitleBar.vue'

const workspaceStore = useWorkspaceStore()
const organizer = useOrganizerStore()
const navItems: { id: ActiveView; label: string }[] = [
  { id: 'today', label: '今日' },
  { id: 'notes', label: '笔记' },
  { id: 'todo', label: '待办' },
  { id: 'calendar', label: '日历' },
  { id: 'milestones', label: '纪念' },
  { id: 'projects', label: '项目' }
]
const viewLabel = computed(() => navItems.find(item => item.id === workspaceStore.activeView)?.label ?? '')
</script>

<template>
  <div class="h-screen flex flex-col bg-white text-gray-900 overflow-hidden relative" :aria-busy="workspaceStore.switching">
    <AppTitleBar :view-label="viewLabel" />
    <div v-if="workspaceStore.unavailableRoot" role="status"
      class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
      <span class="flex-1 break-all">上次打开的工作区暂不可用，当前已打开默认工作区。{{ workspaceStore.unavailableRoot }}</span>
      <button type="button" class="underline" :disabled="workspaceStore.switching"
        @click="workspaceStore.switchWorkspace()">打开其他工作区</button>
      <button type="button" class="underline" @click="workspaceStore.unavailableRoot = ''">关闭提示</button>
    </div>
    <div class="flex-1 min-h-0 flex">
      <nav class="desktop-navigation" aria-label="应用功能" :inert="workspaceStore.switching">
        <button v-for="item in navItems" :key="item.id" type="button"
          :aria-current="workspaceStore.activeView === item.id ? 'page' : undefined"
          @click="workspaceStore.setActiveView(item.id)">{{ item.label }}</button>
      </nav>
      <main class="flex-1 min-w-0 flex overflow-hidden" :inert="workspaceStore.switching">
        <slot />
      </main>
    </div>

    <p v-if="workspaceStore.maintenanceMessage" role="status" class="absolute z-50 right-2 bottom-2 max-w-md border border-gray-300 bg-white p-2 text-xs break-all">
      {{ workspaceStore.maintenanceMessage }} <button class="ml-2" @click="workspaceStore.maintenanceMessage = ''">关闭</button>
    </p>
    <p v-if="organizer.error && !organizer.captureOpen" role="alert" class="absolute z-50 right-2 top-12 max-w-md border border-red-300 bg-white p-2 text-xs text-red-700">
      {{ organizer.error }} <button class="ml-2" @click="organizer.error = ''">关闭</button>
    </p>
    <p v-if="workspaceStore.actionError" role="alert" class="absolute z-50 right-2 bottom-2 border border-red-300 bg-white p-2 text-xs text-red-700">
      {{ workspaceStore.actionError }} <button class="ml-2" @click="workspaceStore.actionError = ''">关闭</button>
    </p>
  </div>
</template>
