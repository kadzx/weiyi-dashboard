<script setup lang="ts">
import { computed } from 'vue'
import type { Task } from '../../../../shared/ipc-channels'

interface Props {
  task: Task
  docTitle: string
  draggableForCalendar?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  draggableForCalendar: false
})

const emit = defineEmits<{
  toggle: [taskId: string, done: boolean]
  openDoc: [docId: string]
  schedule: [task: Task]
}>()

const repeatLabels = { daily: '每天重复', weekdays: '工作日重复', weekly: '每周重复' }
const scheduleLabel = computed(() => {
  if (props.task.scheduledStart === null || props.task.scheduledEnd === null) return ''
  const fmt = (ms: number) =>
    new Date(ms).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  return `${fmt(props.task.scheduledStart)}-${fmt(props.task.scheduledEnd)}`
})
</script>

<template>
  <div
    class="border border-gray-300 bg-white px-2.5 py-2 flex items-start justify-between gap-2 text-sm"
    :class="props.draggableForCalendar ? 'fc-draggable-todo cursor-grab' : ''"
    :data-task-id="props.task.id"
    :data-task-title="props.task.content"
  >
    <label class="flex items-start gap-2 flex-1 min-w-0 cursor-pointer">
      <input
        type="checkbox"
        :checked="props.task.status === 'done'"
        class="mt-1"
        @change="emit('toggle', props.task.id, ($event.target as HTMLInputElement).checked)"
      />
      <div class="min-w-0 flex-1">
        <div :class="props.task.status === 'done' ? 'line-through text-gray-400' : 'text-gray-900'">
          {{ props.task.content || '(空任务)' }}
        </div>
        <div class="mt-0.5 flex flex-wrap gap-2 text-xs text-gray-500">
          <span v-if="props.task.dueDate">截止 {{ props.task.dueDate }}</span>
          <span v-if="scheduleLabel">已排期 {{ scheduleLabel }}</span>
          <span v-if="props.task.repeat">{{ repeatLabels[props.task.repeat] }}</span>
          <span v-if="props.task.remindBeforeMin != null">{{ props.task.remindBeforeMin ? '提前 ' + props.task.remindBeforeMin + ' 分钟提醒' : '开始时提醒' }}</span>
          <span v-if="props.task.priority > 0">P{{ props.task.priority }}</span>
        </div>
      </div>
    </label>

    <button type="button" class="shrink-0 border border-gray-300 px-1.5 py-0.5 text-xs" @click="emit('schedule', props.task)">
      {{ scheduleLabel ? '修改时间' : '安排时间' }}
    </button>
    <button
      type="button"
      class="shrink-0 border border-gray-300 bg-gray-50 px-1.5 py-0.5 text-xs text-gray-700 cursor-pointer"
      @click="emit('openDoc', props.task.docId)"
    >
      {{ props.docTitle }}
    </button>
  </div>
</template>
