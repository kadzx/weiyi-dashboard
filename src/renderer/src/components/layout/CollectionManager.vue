<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import type { Collection, CollectionInput } from '../../../../shared/organizer'
import { useOrganizerStore } from '../../stores/organizer.store'
import { useWorkspaceStore } from '../../stores/workspace.store'
import CollectionResults from '../editor/CollectionResults.vue'

const organizer = useOrganizerStore()
const workspace = useWorkspaceStore()
const selected = ref('')
const editing = ref(false)
const editingId = ref<string>()
const defaults: CollectionInput = { name: '', kind: 'tasks', folder: '', tag: '', text: '', status: 'todo', when: 'week' }
const draft = reactive<CollectionInput>({ ...defaults })
const current = computed(() => organizer.data.collections.find(item => item.id === selected.value))

function edit(item?: Collection) {
  editingId.value = item?.id
  Object.assign(draft, item ? {
    name: item.name, kind: item.kind, folder: item.folder, tag: item.tag,
    text: item.text, status: item.status, when: item.when
  } : defaults)
  editing.value = true
}

async function save() {
  if (!draft.name.trim()) return
  if (await organizer.change({ type: 'save-collection', id: editingId.value, value: { ...draft } })) {
    selected.value = editingId.value ?? organizer.data.collections.at(-1)?.id ?? ''
    editing.value = false
  }
}
</script>

<template>
  <section class="border border-gray-300 p-3 space-y-2 text-sm">
    <div class="flex items-center justify-between gap-2">
      <h2 class="font-semibold">智能清单</h2>
      <button class="border border-gray-300 px-2 py-1" @click="edit()">新建清单</button>
    </div>
    <div v-if="organizer.data.collections.length" class="flex flex-wrap gap-2">
      <select v-model="selected" aria-label="选择智能清单" class="border border-gray-300 px-2 py-1">
        <option value="">选择清单</option>
        <option v-for="item in organizer.data.collections" :key="item.id" :value="item.id">{{ item.name }}</option>
      </select>
      <template v-if="current">
        <button class="border border-gray-300 px-2" @click="edit(current)">编辑条件</button>
        <button class="border border-gray-300 px-2" :disabled="organizer.busy"
          @click="organizer.change({ type: 'delete-collection', id: current.id })">移除清单</button>
      </template>
    </div>
    <form v-if="editing" class="grid grid-cols-2 gap-2 text-xs" @submit.prevent="save">
      <label class="grid gap-1">名称<input v-model="draft.name" required maxlength="80" class="border border-gray-300 p-1" /></label>
      <label class="grid gap-1">条目类型<select v-model="draft.kind" class="border border-gray-300 p-1">
        <option value="tasks">待办</option><option value="notes">笔记</option>
      </select></label>
      <label class="grid gap-1">范围<select v-model="draft.folder" class="border border-gray-300 p-1">
        <option value="">整个工作区</option><option value="notebooks">全部笔记本</option><option value="daily">日记</option>
        <option v-for="folder in workspace.notebookFolders.filter(item => item.path)" :key="folder.path"
          :value="'notebooks/' + folder.path">{{ folder.label }}</option>
      </select></label>
      <label class="grid gap-1">标签<input v-model.trim="draft.tag" maxlength="80" class="border border-gray-300 p-1" /></label>
      <label class="grid gap-1">关键词<input v-model.trim="draft.text" maxlength="100" class="border border-gray-300 p-1" /></label>
      <label class="grid gap-1">日期<select v-model="draft.when" class="border border-gray-300 p-1">
        <option value="any">全部</option><option value="today">今天</option><option value="week">本周</option>
        <option value="overdue">已过日期</option><option value="undated">未设日期</option>
      </select></label>
      <label v-if="draft.kind === 'tasks'" class="grid gap-1">状态<select v-model="draft.status" class="border border-gray-300 p-1">
        <option value="all">全部</option><option value="todo">未完成</option><option value="done">已完成</option>
      </select></label>
      <div class="col-span-2 flex gap-2">
        <button type="submit" class="border border-gray-300 px-2 py-1" :disabled="organizer.busy">保存清单</button>
        <button type="button" @click="editing = false">取消</button>
      </div>
    </form>
    <CollectionResults v-if="current" :id="current.id" />
  </section>
</template>
