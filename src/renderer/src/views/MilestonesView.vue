<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Input, MilestoneSummary } from '../../../shared/ipc-channels'
import {
  calcElapsedDays,
  formatElapsedYMD,
  getNextMilestone
} from '../../../shared/utils/milestone'
import MilestoneFormModal from '../components/milestone/MilestoneFormModal.vue'
import { useEditorStore } from '../stores/editor.store'
import { useMilestoneStore } from '../stores/milestone.store'
import { useWorkspaceStore } from '../stores/workspace.store'

const milestoneStore = useMilestoneStore()
const workspaceStore = useWorkspaceStore()
const editorStore = useEditorStore()

const modalOpen = ref(false)
const editingItem = ref<MilestoneSummary | null>(null)
const pendingDeleteId = ref<string | null>(null)

const selected = computed(() => milestoneStore.selectedMilestone)
const selectedBadgeSyntax = computed(() =>
  selected.value ? '{{day:' + selected.value.id + '}}' : ''
)
const selectedElapsedDays = computed(() =>
  selected.value
    ? calcElapsedDays(selected.value.startDate, selected.value.includeStartDay, milestoneStore.today)
    : 0
)
const selectedYmd = computed(() =>
  selected.value ? formatElapsedYMD(selected.value.startDate, milestoneStore.today) : ''
)
const nextCheckpoint = computed(() => getNextMilestone(selectedElapsedDays.value))

function openNewModal() {
  editingItem.value = null
  modalOpen.value = true
}

function openEditModal(item: MilestoneSummary) {
  editingItem.value = item
  modalOpen.value = true
}

async function handleSubmit(payload: Input<'milestone:upsert'>) {
  await milestoneStore.upsertMilestone(payload)
  modalOpen.value = false
}

async function confirmDelete(id: string) {
  pendingDeleteId.value = null
  await milestoneStore.deleteMilestone(id)
}

async function openTimelineDoc(docId: string) {
  await editorStore.openDocument(docId)
  await workspaceStore.setActiveView('notes')
}
</script>

<template>
  <div class="flex-1 min-w-0 flex bg-white overflow-hidden">
    <aside class="w-80 shrink-0 border-r border-gray-300 flex flex-col overflow-hidden">
      <header class="border-b border-gray-300 px-3 py-2 flex items-center justify-between gap-2">
        <div>
          <h1 class="text-sm font-semibold">纪念日 / 正数日</h1>
          <div class="text-[11px] text-gray-500">自然日计算 · {{ milestoneStore.today }}</div>
        </div>
        <div class="flex gap-1">
          <button
            type="button"
            class="border border-gray-300 bg-white px-2 py-1 text-xs cursor-pointer"
            @click="milestoneStore.toggleDisplayMode()"
          >
            {{ milestoneStore.displayMode === 'days' ? '天数' : '年月日' }}
          </button>
          <button
            type="button"
            class="border border-gray-700 bg-gray-900 text-white px-2 py-1 text-xs cursor-pointer"
            @click="openNewModal"
          >
            + 新建
          </button>
        </div>
      </header>

      <div v-if="milestoneStore.error" class="border-b border-red-300 bg-red-50 px-3 py-1.5 text-xs text-red-700">
        {{ milestoneStore.error }}
      </div>

      <div class="flex-1 overflow-y-auto divide-y divide-gray-200">
        <div v-if="milestoneStore.milestones.length === 0" class="p-4 text-xs text-gray-500">
          暂无正数日，点击右上角「+ 新建」开始记录。
        </div>
        <button
          v-for="item in milestoneStore.milestones"
          :key="item.id"
          type="button"
          class="w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer"
          :class="item.id === milestoneStore.selectedId ? 'bg-gray-100' : 'bg-white hover:bg-gray-50'"
          @click="milestoneStore.selectMilestone(item.id)"
        >
          <div class="min-w-0">
            <div class="text-sm font-medium truncate">
              {{ item.icon || '📌' }} {{ item.title }}
              <span v-if="item.isPinned" class="text-[10px] border border-gray-300 px-1 ml-1">置顶</span>
            </div>
            <div class="text-xs text-gray-500">起始 {{ item.startDate }}</div>
          </div>
          <div class="shrink-0 text-right text-xs font-semibold text-gray-800">
            <span v-if="milestoneStore.displayMode === 'days'">
              第 {{ calcElapsedDays(item.startDate, item.includeStartDay, milestoneStore.today) }} 天
            </span>
            <span v-else>
              {{ formatElapsedYMD(item.startDate, milestoneStore.today) }}
            </span>
          </div>
        </button>
      </div>
    </aside>

    <section class="flex-1 min-w-0 flex flex-col overflow-hidden">
      <div v-if="!selected" class="flex-1 flex items-center justify-center text-sm text-gray-500">
        请选择一个正数日查看详情与关联笔记时间轴
      </div>

      <template v-else>
        <header class="border-b border-gray-300 p-4 space-y-3">
          <div class="flex items-start justify-between gap-3">
            <div>
              <h2 class="text-lg font-semibold">{{ selected.icon || '📌' }} {{ selected.title }}</h2>
              <div class="text-xs text-gray-500 mt-0.5">
                起始日：{{ selected.startDate }} ·
                {{ selected.includeStartDay ? '含起始日' : '不含起始日' }} ·
                徽章语法：<code class="border border-gray-300 bg-gray-50 px-1">{{ selectedBadgeSyntax }}</code>
              </div>
            </div>
            <div class="flex gap-1.5 text-xs shrink-0">
              <button
                type="button"
                class="border border-gray-300 bg-white px-2.5 py-1 cursor-pointer"
                @click="milestoneStore.togglePin(selected.id)"
              >
                {{ selected.isPinned ? '取消置顶' : '置顶' }}
              </button>
              <button
                type="button"
                class="border border-gray-300 bg-white px-2.5 py-1 cursor-pointer"
                @click="openEditModal(selected)"
              >
                编辑
              </button>
              <button
                type="button"
                class="border border-red-400 text-red-700 bg-white px-2.5 py-1 cursor-pointer"
                @click="pendingDeleteId = selected.id"
              >
                删除
              </button>
            </div>
          </div>

          <div v-if="pendingDeleteId === selected.id" class="border border-red-300 bg-red-50 p-2 flex items-center justify-between text-xs text-red-900">
            <span>确认删除「{{ selected.title }}」？</span>
            <div class="flex gap-2">
              <button type="button" class="border border-gray-300 bg-white px-2 py-0.5 cursor-pointer" @click="pendingDeleteId = null">
                取消
              </button>
              <button type="button" class="border border-red-600 bg-red-600 text-white px-2 py-0.5 cursor-pointer" @click="confirmDelete(selected.id)">
                确认删除
              </button>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-3 text-sm">
            <div class="border border-gray-300 bg-gray-50 p-3">
              <div class="text-xs text-gray-500">已坚持天数</div>
              <div class="text-xl font-bold mt-1">第 {{ selectedElapsedDays }} 天</div>
            </div>
            <div class="border border-gray-300 bg-gray-50 p-3">
              <div class="text-xs text-gray-500">自然历时</div>
              <div class="text-base font-semibold mt-1">{{ selectedYmd }}</div>
            </div>
            <div class="border border-gray-300 bg-gray-50 p-3">
              <div class="text-xs text-gray-500">下一个关键里程碑</div>
              <div class="text-base font-semibold mt-1">
                第 {{ nextCheckpoint.target }} 天（还剩 {{ nextCheckpoint.remaining }} 天）
              </div>
            </div>
          </div>
        </header>

        <div class="flex-1 overflow-y-auto p-4 space-y-2">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-semibold text-gray-700">
              关联笔记时间轴 ({{ milestoneStore.timelineDocs.length }})
            </h3>
            <span class="text-xs text-gray-500">
              {{ selected.linkedTag ? `关联标签 #${selected.linkedTag}` : '未设置关联标签' }}
            </span>
          </div>

          <div v-if="milestoneStore.timelineLoading" class="text-xs text-gray-500">加载时间轴…</div>
          <div v-else-if="milestoneStore.timelineDocs.length === 0" class="border border-dashed border-gray-300 p-4 text-xs text-gray-500">
            暂无关联文档。给任意笔记添加标签 #{{ selected.linkedTag || 'xxx' }} 或关联文档即可在此按时间倒序聚合。
          </div>
          <ul v-else class="space-y-2">
            <li
              v-for="doc in milestoneStore.timelineDocs"
              :key="doc.id"
              class="border border-gray-300 p-3 flex items-center justify-between gap-2"
            >
              <div class="min-w-0">
                <button
                  type="button"
                  class="text-sm font-medium text-blue-700 underline cursor-pointer"
                  @click="openTimelineDoc(doc.id)"
                >
                  {{ doc.title }}
                </button>
                <div class="text-xs text-gray-500 mt-0.5">{{ doc.relPath }}</div>
              </div>
              <div class="text-xs text-gray-500 shrink-0">
                {{ doc.dailyDate || doc.id.slice(0, 8) }}
              </div>
            </li>
          </ul>
        </div>
      </template>
    </section>

    <MilestoneFormModal
      :open="modalOpen"
      :initial="editingItem"
      :documents="workspaceStore.allDocuments"
      @close="modalOpen = false"
      @submit="handleSubmit"
    />
  </div>
</template>
