<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import type { Project } from '../../../shared/organizer'
import { useOrganizerStore } from '../stores/organizer.store'
import { useWorkspaceStore } from '../stores/workspace.store'

const organizer = useOrganizerStore()
const workspace = useWorkspaceStore()
const mode = ref<'board' | 'table'>('board')
const columns: { value: Project['status']; label: string }[] = [
  { value: 'todo', label: '待开始' }, { value: 'doing', label: '进行中' }, { value: 'done', label: '已完成' }
]
const priorities: { value: Project['priority']; label: string }[] = [
  { value: 'normal', label: '普通' }, { value: 'high', label: '高' }, { value: 'low', label: '低' }
]
const rows = computed(() => organizer.data.projects.filter(project => workspace.docById.has(project.docId)))
const available = computed(() => workspace.allDocuments.filter(doc => !rows.value.some(row => row.docId === doc.id)))
const form = reactive<Project>({ docId: '', status: 'todo', priority: 'normal', due: '' })
const adding = ref(false)

function edit(project?: Project) {
  Object.assign(form, project ?? { docId: '', status: 'todo', priority: 'normal', due: '' })
  adding.value = true
}

async function save() {
  if (form.docId && await organizer.change({ type: 'save-project', value: { ...form } })) adding.value = false
}

function move(project: Project, status: Project['status']) {
  if (project.status !== status) void organizer.change({ type: 'save-project', value: { ...project, status } })
}

function drop(event: DragEvent, status: Project['status']) {
  const id = event.dataTransfer?.getData('application/x-weiyi-project')
  const project = rows.value.find(row => row.docId === id)
  if (project) move(project, status)
}

function drag(event: DragEvent, docId: string) {
  event.dataTransfer?.setData('application/x-weiyi-project', docId)
}
</script>

<template>
  <main class="flex-1 overflow-auto bg-white space-y-4 p-4">
    <header class="flex flex-wrap items-center gap-2 border-b border-gray-300 pb-3">
      <h1 class="text-lg font-semibold mr-2">项目</h1>
      <button class="border border-gray-300 px-2 py-1" :aria-pressed="mode === 'board'" @click="mode = 'board'">看板</button>
      <button class="border border-gray-300 px-2 py-1" :aria-pressed="mode === 'table'" @click="mode = 'table'">表格</button>
      <button class="border border-gray-300 px-2 py-1" @click="edit()">添加项目笔记</button>
    </header>
    <form v-if="adding" class="border border-gray-300 p-3 flex flex-wrap gap-2 items-end text-sm" @submit.prevent="save">
      <label class="grid gap-1">笔记<select v-model="form.docId" required class="border border-gray-300 p-1">
        <option value="">选择笔记</option>
        <option v-if="form.docId && rows.some(item => item.docId === form.docId)" :value="form.docId">{{ workspace.docById.get(form.docId)?.title }}</option>
        <option v-for="doc in available" :key="doc.id" :value="doc.id">{{ doc.title }} · {{ doc.relPath }}</option>
      </select></label>
      <label class="grid gap-1">状态<select v-model="form.status" class="border border-gray-300 p-1">
        <option v-for="column in columns" :key="column.value" :value="column.value">{{ column.label }}</option>
      </select></label>
      <label class="grid gap-1">优先级<select v-model="form.priority" class="border border-gray-300 p-1">
        <option v-for="priority in priorities" :key="priority.value" :value="priority.value">{{ priority.label }}</option>
      </select></label>
      <label class="grid gap-1">截止日<input v-model="form.due" type="date" class="border border-gray-300 p-1" /></label>
      <button type="submit" class="border border-gray-300 px-2 py-1" :disabled="organizer.busy">保存项目</button>
      <button type="button" class="px-2 py-1" @click="adding = false">取消</button>
    </form>
    <p v-if="!rows.length" class="text-sm text-gray-500">添加一篇项目笔记后，就可以安排状态和截止日。</p>
    <div v-if="mode === 'board' && rows.length" class="grid grid-cols-1 md:grid-cols-3 gap-3">
      <section v-for="column in columns" :key="column.value" class="min-h-44 border border-gray-300 bg-gray-50 p-2"
        :aria-label="column.label" @dragover.prevent @drop.prevent="drop($event, column.value)">
        <h2 class="font-semibold">{{ column.label }}</h2>
        <article v-for="project in rows.filter(item => item.status === column.value)" :key="project.docId"
          class="mt-2 border border-gray-300 bg-white p-2 space-y-1 text-sm" :draggable="!organizer.busy"
          @dragstart="drag($event, project.docId)">
          <button class="font-medium underline text-left" @click="organizer.open(project.docId)">{{ workspace.docById.get(project.docId)?.title }}</button>
          <p class="text-xs text-gray-600">{{ priorities.find(item => item.value === project.priority)?.label }}优先级 {{ project.due }}</p>
          <select :value="project.status" aria-label="更改状态" class="border border-gray-300 text-xs mr-2"
            :disabled="organizer.busy" @change="move(project, ($event.target as HTMLSelectElement).value as Project['status'])">
            <option v-for="item in columns" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
          <button class="text-xs underline" @click="edit(project)">编辑</button>
        </article>
      </section>
    </div>
    <table v-else-if="rows.length" class="w-full text-sm border border-gray-300">
      <thead class="bg-gray-100"><tr><th class="text-left p-2">笔记</th><th>状态</th><th>优先级</th><th>截止日</th><th>操作</th></tr></thead>
      <tbody>
        <tr v-for="project in rows" :key="project.docId" class="border-t border-gray-300 text-center">
          <td class="text-left p-2"><button class="underline" @click="organizer.open(project.docId)">{{ workspace.docById.get(project.docId)?.title }}</button></td>
          <td>{{ columns.find(item => item.value === project.status)?.label }}</td>
          <td>{{ priorities.find(item => item.value === project.priority)?.label }}</td>
          <td>{{ project.due || '—' }}</td>
          <td><button class="underline mr-2" @click="edit(project)">编辑</button>
            <button class="underline" :disabled="organizer.busy" @click="organizer.change({ type: 'delete-project', docId: project.docId })">移出项目</button></td>
        </tr>
      </tbody>
    </table>
  </main>
</template>
