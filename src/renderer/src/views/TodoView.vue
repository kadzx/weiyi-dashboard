<script setup lang="ts">
import { ref } from 'vue'
import type { Task } from '../../../shared/ipc-channels'
import TodoCreateForm from '../components/todo/TodoCreateForm.vue'
import TaskScheduleDialog from '../components/todo/TaskScheduleDialog.vue'
import OverdueBanner from '../components/todo/OverdueBanner.vue'
import TodoItemRow from '../components/todo/TodoItemRow.vue'
import { useEditorStore } from '../stores/editor.store'
import { useTodoStore, type TodoFilter } from '../stores/todo.store'
import { useWorkspaceStore } from '../stores/workspace.store'

const todoStore = useTodoStore()
const editorStore = useEditorStore()
const workspaceStore = useWorkspaceStore()

const scheduling = ref<Task>()

const filters: { id: TodoFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'todo', label: '未完成' },
  { id: 'done', label: '已完成' }
]

function docTitle(docId: string): string {
  return workspaceStore.docById.get(docId)?.title ?? docId
}

async function jumpToDoc(docId: string) {
  await editorStore.openDocument(docId)
  await workspaceStore.setActiveView('notes')
}
</script>

<template>
  <div class="flex-1 min-w-0 flex flex-col bg-white overflow-hidden">
    <header class="border-b border-gray-300 px-4 py-3 flex items-center justify-between gap-4">
      <div>
        <h1 class="text-base font-semibold">每日待办看板</h1>
        <p class="text-xs text-gray-500">今日：{{ todoStore.today }} · 勾选状态会同步到来源笔记</p>
      </div>
      <div class="flex items-center gap-1">
        <button
          v-for="filter in filters"
          :key="filter.id"
          type="button"
          class="border px-2.5 py-1 text-xs cursor-pointer"
          :class="todoStore.statusFilter === filter.id ? 'border-gray-700 bg-gray-900 text-white' : 'border-gray-300 bg-white text-gray-700'"
          @click="todoStore.setFilter(filter.id)"
        >
          {{ filter.label }}
        </button>
        <button
          type="button"
          class="border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-700 cursor-pointer ml-2"
          @click="todoStore.loadTasks()"
        >
          刷新
        </button>
      </div>
    </header>

    <div class="flex-1 overflow-y-auto p-4 space-y-4">
      <TodoCreateForm />

      <div v-if="todoStore.error" class="border border-red-400 bg-red-50 px-3 py-2 text-xs text-red-700">
        {{ todoStore.error }}
      </div>

      <OverdueBanner :count="todoStore.overdueTasks.length" @postpone="todoStore.postponeOverdue()" />

      <section v-if="todoStore.overdueTasks.length > 0" class="space-y-2">
        <h2 class="text-xs font-semibold text-red-700">逾期未完成 ({{ todoStore.overdueTasks.length }})</h2>
        <div class="space-y-1.5">
          <TodoItemRow
            v-for="task in todoStore.overdueTasks"
            :key="task.id"
            :task="task"
            :doc-title="docTitle(task.docId)"
            @toggle="(id, done) => todoStore.toggleTask(id, done)"
            @open-doc="jumpToDoc"
            @schedule="scheduling = $event"
          />
        </div>
      </section>

      <section class="space-y-2">
        <h2 class="text-xs font-semibold text-gray-700">今日待办 ({{ todoStore.todayTasks.length }})</h2>
        <div v-if="todoStore.todayTasks.length === 0" class="border border-dashed border-gray-300 p-3 text-xs text-gray-500">
          今日暂无待办任务
        </div>
        <div v-else class="space-y-1.5">
          <TodoItemRow
            v-for="task in todoStore.todayTasks"
            :key="task.id"
            :task="task"
            :doc-title="docTitle(task.docId)"
            @toggle="(id, done) => todoStore.toggleTask(id, done)"
            @open-doc="jumpToDoc"
            @schedule="scheduling = $event"
          />
        </div>
      </section>

      <section v-if="todoStore.upcomingTasks.length > 0" class="space-y-2">
        <h2 class="text-xs font-semibold text-gray-700">未来计划 ({{ todoStore.upcomingTasks.length }})</h2>
        <div class="space-y-1.5">
          <TodoItemRow
            v-for="task in todoStore.upcomingTasks"
            :key="task.id"
            :task="task"
            :doc-title="docTitle(task.docId)"
            @toggle="(id, done) => todoStore.toggleTask(id, done)"
            @open-doc="jumpToDoc"
            @schedule="scheduling = $event"
          />
        </div>
      </section>

      <section v-if="todoStore.backlogTasks.length > 0" class="space-y-2">
        <h2 class="text-xs font-semibold text-gray-700">无日期笔记待办 ({{ todoStore.backlogTasks.length }})</h2>
        <div class="space-y-1.5">
          <TodoItemRow
            v-for="task in todoStore.backlogTasks"
            :key="task.id"
            :task="task"
            :doc-title="docTitle(task.docId)"
            @toggle="(id, done) => todoStore.toggleTask(id, done)"
            @open-doc="jumpToDoc"
            @schedule="scheduling = $event"
          />
        </div>
      </section>
    </div>
    <TaskScheduleDialog v-if="scheduling" :task="scheduling" @close="scheduling = undefined"
      @source="(id, blockId) => { scheduling = undefined; editorStore.openReferenceTab(id, blockId) }" />
  </div>
</template>
