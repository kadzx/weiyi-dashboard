<script setup lang="ts">
import { computed, ref } from 'vue'
import { useOrganizerStore } from '../stores/organizer.store'
import { useWorkspaceStore } from '../stores/workspace.store'
import { useTodoStore } from '../stores/todo.store'
import TodoCreateForm from '../components/todo/TodoCreateForm.vue'
import FavoritePanel from '../components/tree/FavoritePanel.vue'
import CollectionManager from '../components/layout/CollectionManager.vue'

const organizer = useOrganizerStore()
const workspace = useWorkspaceStore()
const todo = useTodoStore()
const dueTasks = computed(() => todo.tasks.filter(task => task.dueDate === todo.today && task.status !== 'cancelled')
  .concat(todo.overdueTasks))
const addingTask = ref(false)
const pending = ref('')
const folder = ref('')
const due = ref('')

async function archive(task: boolean) {
  if (await organizer.archive({ id: pending.value, folder: folder.value, due: due.value, task })) pending.value = ''
}
</script>

<template>
  <main class="flex-1 overflow-auto p-4 space-y-4 bg-white">
    <header class="flex flex-wrap items-center gap-3 border-b border-gray-300 pb-3">
      <h1 class="text-lg font-semibold mr-2">今日</h1>
      <time class="text-sm text-gray-600">{{ todo.today }}</time>
      <button class="border border-gray-300 px-2 py-1" @click="workspace.openDailyNote()">打开今日日记</button>
      <button class="border border-gray-300 px-2 py-1" @click="addingTask = !addingTask">{{ addingTask ? '收起添加' : '新建待办' }}</button>
      <button class="border border-gray-300 px-2 py-1" title="Ctrl+Shift+N" @click="organizer.captureOpen = true">快速收集</button>
    </header>
    <TodoCreateForm v-if="addingTask" @created="addingTask = false" />
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <section class="border border-gray-300 p-3 space-y-2 text-sm">
        <h2 class="font-semibold">到期待办</h2>
        <p v-if="!dueTasks.length" class="text-gray-500">今天没有到期待办。</p>
        <ul class="divide-y divide-gray-200">
          <li v-for="task in dueTasks" :key="task.id" class="py-1 flex gap-2 items-center">
            <input type="checkbox" :checked="task.status === 'done'" :aria-label="task.content"
              @change="todo.toggleTask(task.id, ($event.target as HTMLInputElement).checked)" />
            <button type="button" class="text-left underline" @click="organizer.open(task.docId, task.id)">{{ task.content }}</button>
            <span class="ml-auto text-xs text-gray-500">{{ task.dueDate }}</span>
          </li>
        </ul>
      </section>
      <section class="border border-gray-300 p-3 space-y-2 text-sm">
        <h2 class="font-semibold">收集箱</h2>
        <p v-if="!organizer.inbox.length" class="text-gray-500">没有未整理的收集项。</p>
        <article v-for="item in organizer.inbox" :key="item.id" class="border-b border-gray-200 pb-2">
          <p class="whitespace-pre-wrap break-words">{{ item.text }}</p>
          <button v-if="pending !== item.id" class="border border-gray-300 px-2 mt-1"
            @click="pending = item.id; folder = ''; due = ''">整理</button>
          <div v-else class="flex flex-wrap gap-2 mt-2 text-xs">
            <select v-model="folder" aria-label="归档目录" class="border border-gray-300">
              <option v-for="option in workspace.notebookFolders" :key="option.path" :value="option.path">{{ option.label }}</option>
            </select>
            <input v-model="due" type="date" aria-label="待办截止日" class="border border-gray-300" />
            <button :disabled="organizer.busy" class="border border-gray-300 px-1" @click="archive(false)">归档成笔记</button>
            <button :disabled="organizer.busy" class="border border-gray-300 px-1" @click="archive(true)">转为待办</button>
            <button @click="pending = ''">取消</button>
          </div>
        </article>
      </section>
      <CollectionManager />
      <section class="border border-gray-300 p-3 space-y-2 text-sm">
        <h2 class="font-semibold">常用笔记</h2>
        <p v-if="!organizer.data.pinned.length && !organizer.data.favorites.length" class="text-gray-500">从笔记工具栏添加置顶或收藏。</p>
        <FavoritePanel />
      </section>
    </div>
  </main>
</template>
