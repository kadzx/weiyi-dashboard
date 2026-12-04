<script setup lang="ts">
import { ref } from 'vue'
import TaskTimingFields from './TaskTimingFields.vue'
import type { Task } from '../../../../shared/ipc-channels'
import { localDateTime, parseTaskTimes } from '../../composables/taskTimes'
import { useTodoStore } from '../../stores/todo.store'

const props = defineProps<{ task: Task; suggestedStart?: number }>()
const emit = defineEmits<{ close: []; source: [docId: string, blockId: string] }>()
const todo = useTodoStore()
const initial = props.task.scheduledStart ?? props.suggestedStart
const start = ref(initial === undefined || initial === null ? '' : localDateTime(initial))
const end = ref(props.task.scheduledEnd === null ? '' : localDateTime(props.task.scheduledEnd))
const repeat = ref(props.task.repeat)
const reminder = ref(props.task.remindBeforeMin)
const error = ref('')
const busy = ref(false)

async function save() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const schedule = start.value || end.value ? parseTaskTimes(start.value, end.value) : undefined
    await todo.updateOptions({ id: props.task.id, schedule, repeat: repeat.value, remindBeforeMin: schedule ? reminder.value : null })
    emit('close')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '排期失败'
  } finally { busy.value = false }
}

async function clear() {
  if (busy.value) return
  busy.value = true
  try {
    if (await todo.clearSchedule(props.task.id)) emit('close')
    else error.value = todo.error ?? '取消排期失败'
  } finally { busy.value = false }
}
</script>

<template>
  <div class="fixed inset-0 z-50 grid place-items-center bg-gray-200/70" @keydown.esc="!busy && emit('close')">
    <form class="w-96 max-w-full border border-gray-300 bg-white p-4 space-y-3 text-sm" role="dialog"
      aria-modal="true" aria-label="待办排期" @submit.prevent="save">
      <header class="flex items-center justify-between gap-2">
        <strong>待办排期</strong><button type="button" :disabled="busy" @click="emit('close')">关闭</button>
      </header>
      <p class="break-words">{{ props.task.content }}</p>
      <label class="grid gap-1">开始时间<input v-model="start" type="datetime-local" class="border border-gray-300 px-2 py-1" /></label>
      <label class="grid gap-1">结束时间<input v-model="end" type="datetime-local" class="border border-gray-300 px-2 py-1" /></label>
      <TaskTimingFields v-model:repeat="repeat" v-model:reminder="reminder" :scheduled="Boolean(start && end)" />
      <p v-if="error" role="alert" class="text-red-700">{{ error }}</p>
      <div class="flex flex-wrap gap-2">
        <button type="submit" class="border border-gray-500 px-2 py-1" :disabled="busy">保存排期</button>
        <button v-if="props.task.scheduledStart !== null" type="button" class="border border-gray-300 px-2 py-1" :disabled="busy" @click="clear">清除排期</button>
        <button type="button" class="border border-gray-300 px-2 py-1" :disabled="busy"
          @click="emit('source', props.task.docId, props.task.id)">打开来源笔记</button>
      </div>
    </form>
  </div>
</template>
