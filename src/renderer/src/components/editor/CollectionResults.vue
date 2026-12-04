<script setup lang="ts">
import { ref, watch } from 'vue'
import type { CollectionRow } from '../../../../shared/organizer'
import { useOrganizerStore } from '../../stores/organizer.store'
import { useTodoStore } from '../../stores/todo.store'
import { useWorkspaceStore } from '../../stores/workspace.store'

const props = defineProps<{ id: string; readOnly?: boolean }>()
const organizer = useOrganizerStore()
const todo = useTodoStore()
const workspace = useWorkspaceStore()
const rows = ref<CollectionRow[]>([])
const error = ref('')
const loading = ref(false)
let sequence = 0

async function load() {
  const current = ++sequence
  loading.value = true
  error.value = ''
  try {
    const result = await organizer.collectionRows(props.id)
    if (sequence === current) rows.value = result
  } catch (cause) {
    if (sequence === current) { rows.value = []; error.value = cause instanceof Error ? cause.message : '无法加载智能清单' }
  } finally { if (sequence === current) loading.value = false }
}

watch([() => props.id, () => organizer.data.collections, () => workspace.tree, () => todo.tasks, () => todo.today], load, { immediate: true })
</script>

<template>
  <div class="text-xs">
    <p v-if="error" class="text-red-700">{{ error }}</p>
    <p v-else-if="loading" class="text-gray-500">正在加载清单…</p>
    <p v-else-if="!rows.length" class="text-gray-500">没有符合条件的条目。</p>
    <ul v-else class="max-h-64 overflow-auto divide-y divide-gray-200">
      <li v-for="row in rows" :key="row.key" class="py-1 flex gap-2 items-start">
        <button v-if="!props.readOnly" type="button" class="flex-1 text-left underline"
          @click="organizer.open(row.docId, row.blockId)">{{ row.done ? '✓ ' : '' }}{{ row.title }}</button>
        <span v-else class="flex-1">{{ row.done ? '✓ ' : '' }}{{ row.title }}</span>
        <span v-if="row.due" class="shrink-0 text-gray-500">{{ row.due }}</span>
      </li>
    </ul>
  </div>
</template>
