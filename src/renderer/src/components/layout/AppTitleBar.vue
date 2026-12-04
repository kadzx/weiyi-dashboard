<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useEditorStore } from '../../stores/editor.store'
import { useWorkspaceStore } from '../../stores/workspace.store'
import WorkspaceMaintenance from './WorkspaceMaintenance.vue'

const props = defineProps<{ viewLabel: string }>()
const workspace = useWorkspaceStore()
const editor = useEditorStore()
const picker = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const chooseFolder = ref<HTMLButtonElement>()
const expanded = ref(false)
const currentName = computed(() => workspace.workspaceRoot ? folderName(workspace.workspaceRoot) : '选择工作区')
const recentWorkspaces = computed(() => workspace.recent.filter(root => root !== workspace.workspaceRoot))
const contextName = computed(() => [props.viewLabel,
  workspace.activeView === 'notes' ? editor.activeDoc?.title : undefined].filter(Boolean).join(' / '))

function folderName(root: string) {
  if (/^[A-Za-z]:[\\/]?$/.test(root)) return root
  return root.split(/[\\/]/).filter(Boolean).at(-1) ?? root
}

function close(restoreFocus = false) {
  if (!expanded.value) return
  expanded.value = false
  if (restoreFocus) trigger.value?.focus()
}

async function toggle() {
  if (expanded.value) { close(); return }
  expanded.value = true
  void workspace.loadRecent()
  await nextTick()
  chooseFolder.value?.focus()
}

function outside(event: PointerEvent) {
  if (picker.value && !event.composedPath().includes(picker.value)) close()
}

onMounted(() => document.addEventListener('pointerdown', outside, true))
onUnmounted(() => document.removeEventListener('pointerdown', outside, true))
</script>

<template>
  <header class="desktop-titlebar">
    <div class="desktop-titlebar-inner">
      <div ref="picker" class="workspace-picker-anchor" @keydown.esc.stop.prevent="close(true)">
        <button ref="trigger" type="button" class="workspace-trigger" aria-label="工作区"
          aria-controls="desktop-workspaces" :aria-expanded="expanded" :title="workspace.workspaceRoot || '工作区'"
          @click="toggle">
          <span class="workspace-mark" aria-hidden="true">{{ workspace.workspaceRoot ? Array.from(currentName)[0] : 'W' }}</span>
          <span class="truncate font-semibold">{{ currentName }}</span>
          <span class="workspace-chevron" aria-hidden="true">▾</span>
        </button>
        <section v-if="expanded" id="desktop-workspaces" class="workspace-picker" aria-label="工作区">
          <div v-if="workspace.workspaceRoot" class="workspace-current">
            <div class="workspace-section-label">当前工作区</div>
            <strong>{{ currentName }}</strong>
            <p class="break-all">{{ workspace.workspaceRoot }}</p>
          </div>
          <button ref="chooseFolder" type="button" class="workspace-open"
            :disabled="workspace.switching" @click="workspace.switchWorkspace()">打开工作区文件夹…</button>

          <div v-if="recentWorkspaces.length" class="workspace-recent">
            <p class="workspace-section-label">最近打开</p>
            <button v-for="recent in recentWorkspaces" :key="recent" type="button" :aria-label="recent"
              class="workspace-recent-entry" :disabled="workspace.switching" @click="workspace.switchWorkspace(recent)">
              <strong class="block truncate">{{ folderName(recent) }}</strong>
              <span class="block truncate" :title="recent">{{ recent }}</span>
            </button>
          </div>

          <p v-if="workspace.switching" role="status" class="px-2 text-sm text-slate-600">正在保存并切换工作区…</p>
          <details v-if="workspace.ready" class="workspace-tools">
            <summary>工作区管理</summary>
            <WorkspaceMaintenance />
            <p v-if="workspace.sqliteVersion" class="mt-2 text-xs text-slate-500">SQLite {{ workspace.sqliteVersion }}</p>
          </details>
        </section>
      </div>

      <span class="desktop-window-context truncate" :title="contextName">{{ contextName }}</span>
      <div v-if="workspace.activeView === 'notes' && workspace.ready" class="desktop-panel-controls" aria-label="笔记侧栏">
        <button type="button" :title="workspace.leftSidebarOpen ? '收起目录' : '显示目录'" aria-label="笔记目录"
          aria-controls="note-directory-panel" :aria-pressed="workspace.leftSidebarOpen"
          @click="workspace.leftSidebarOpen = !workspace.leftSidebarOpen">目录</button>
        <button type="button" :title="workspace.rightSidebarOpen ? '收起辅助栏' : '显示辅助栏'" aria-label="笔记辅助栏"
          aria-controls="note-information-panel" :aria-pressed="workspace.rightSidebarOpen"
          @click="workspace.toggleRightSidebar()">辅助栏</button>
      </div>
    </div>
  </header>
</template>
