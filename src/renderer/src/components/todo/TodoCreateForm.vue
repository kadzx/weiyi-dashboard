<script setup lang="ts">
import { ref } from 'vue'
import type { TaskRepeat } from '../../../../shared/utils/taskTiming'
import TaskTimingFields from './TaskTimingFields.vue'
import { parseTaskTimes } from '../../composables/taskTimes'
import { useTodoStore } from '../../stores/todo.store'

const emit = defineEmits<{ created: [] }>()
const todo = useTodoStore()
const title = ref('')
const date = ref(todo.today)
const timed = ref(false)
const start = ref('')
const end = ref('')
const repeat = ref<TaskRepeat | null>(null)
const reminder = ref<number | null>(null)
const busy = ref(false)
const error = ref('')

async function submit() {
  if (busy.value) return
  error.value = ''
  busy.value = true
  try {
    const schedule = timed.value ? parseTaskTimes(start.value, end.value) : undefined
    if (await todo.addTask({ title: title.value, date: date.value, schedule, repeat: repeat.value ?? undefined, remindBeforeMin: schedule ? reminder.value ?? undefined : undefined })) {
      title.value = ''
      start.value = ''
      end.value = ''
      repeat.value = null
      reminder.value = null
      emit('created')
    } else error.value = todo.error ?? '添加待办失败'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '时间输入无效'
  } finally { busy.value = false }
}
</script>

<template>
  <form class="border border-gray-300 p-3 space-y-2 text-sm" aria-label="添加待办" @submit.prevent="submit">
    <div class="flex flex-wrap items-end gap-2">
      <label class="flex-1 min-w-48 grid gap-1">待办内容
        <input v-model.trim="title" required maxlength="500" class="border border-gray-300 px-2 py-1" placeholder="要做什么？" />
      </label>
      <label class="grid gap-1">截止日期
        <input v-model="date" type="date" required class="border border-gray-300 px-2 py-1" />
      </label>
      <label class="flex items-center gap-1 py-1"><input v-model="timed" type="checkbox" />安排时间</label>
      <button type="submit" class="border border-gray-500 px-2 py-1" :disabled="busy">添加待办</button>
    </div>
    <div v-if="timed" class="flex flex-wrap gap-2">
      <label class="grid gap-1">开始时间<input v-model="start" type="datetime-local" required class="border border-gray-300 px-2 py-1" /></label>
      <label class="grid gap-1">结束时间<input v-model="end" type="datetime-local" required class="border border-gray-300 px-2 py-1" /></label>
    </div>
    <TaskTimingFields v-model:repeat="repeat" v-model:reminder="reminder" :scheduled="timed" />
    <p v-if="error" class="text-red-700" role="alert">{{ error }}</p>
  </form>
</template>
