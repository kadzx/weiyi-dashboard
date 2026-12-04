<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import type { CalendarEvent, DocumentInfo, Input } from '../../../../shared/ipc-channels'

interface Props {
  open: boolean
  initialEvent: CalendarEvent | null
  defaultStartMs: number
  defaultEndMs: number
  documents: DocumentInfo[]
}

const props = defineProps<Props>()

const emit = defineEmits<{
  close: []
  save: [payload: Input<'event:upsert'>]
  remove: [id: string]
}>()

const form = reactive({
  title: '',
  isAllDay: false,
  startInput: '',
  endInput: '',
  remindBeforeMin: 15,
  linkedDocId: '',
  notes: ''
})
const validationError = ref('')

function toLocalDateTimeInput(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

watch(
  () => [props.open, props.initialEvent, props.defaultStartMs, props.defaultEndMs] as const,
  () => {
    validationError.value = ''
    if (props.initialEvent) {
      form.title = props.initialEvent.title
      form.isAllDay = props.initialEvent.isAllDay
      form.startInput = toLocalDateTimeInput(props.initialEvent.startTime)
      form.endInput = toLocalDateTimeInput(props.initialEvent.endTime)
      form.remindBeforeMin = props.initialEvent.remindBeforeMin
      form.linkedDocId = props.initialEvent.linkedDocId ?? ''
      form.notes = props.initialEvent.notes
    } else {
      form.title = ''
      form.isAllDay = false
      form.startInput = toLocalDateTimeInput(props.defaultStartMs)
      form.endInput = toLocalDateTimeInput(props.defaultEndMs)
      form.remindBeforeMin = 15
      form.linkedDocId = ''
      form.notes = ''
    }
  },
  { immediate: true }
)

function handleSave() {
  if (!form.title.trim()) {
    validationError.value = '请输入日程标题'
    return
  }
  const startMs = new Date(form.startInput).getTime()
  const endMs = new Date(form.endInput).getTime()
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    validationError.value = '结束时间必须晚于开始时间'
    return
  }
  emit('save', {
    id: props.initialEvent?.id,
    title: form.title.trim(),
    startTime: startMs,
    endTime: endMs,
    isAllDay: form.isAllDay,
    linkedDocId: form.linkedDocId || null,
    remindBeforeMin: Math.max(0, Math.floor(Number(form.remindBeforeMin) || 0)),
    notes: form.notes
  })
}
</script>

<template>
  <div v-if="props.open" class="fixed inset-0 z-50 bg-black/25 flex items-center justify-center p-4">
    <div class="w-full max-w-md border border-gray-400 bg-white p-4 space-y-3 text-sm">
      <div class="flex items-center justify-between border-b border-gray-300 pb-2">
        <h3 class="font-semibold">{{ props.initialEvent ? '编辑日程' : '新建日程' }}</h3>
        <button type="button" class="text-xs border border-gray-300 px-2 py-0.5 cursor-pointer" @click="emit('close')">
          关闭
        </button>
      </div>

      <div v-if="validationError" class="border border-red-400 bg-red-50 px-2 py-1 text-xs text-red-700">
        {{ validationError }}
      </div>

      <div class="space-y-2 text-xs">
        <label class="block">
          <span class="block text-gray-600 mb-1">日程标题</span>
          <input v-model="form.title" type="text" class="w-full border border-gray-300 px-2 py-1" placeholder="例如：项目周会" />
        </label>

        <div class="grid grid-cols-2 gap-2">
          <label class="block">
            <span class="block text-gray-600 mb-1">开始时间</span>
            <input v-model="form.startInput" type="datetime-local" class="w-full border border-gray-300 px-2 py-1" />
          </label>
          <label class="block">
            <span class="block text-gray-600 mb-1">结束时间</span>
            <input v-model="form.endInput" type="datetime-local" class="w-full border border-gray-300 px-2 py-1" />
          </label>
        </div>

        <div class="grid grid-cols-2 gap-2 items-center">
          <label class="flex items-center gap-2">
            <input v-model="form.isAllDay" type="checkbox" />
            <span>全天事件</span>
          </label>
          <label class="block">
            <span class="block text-gray-600 mb-1">提前提醒（分钟）</span>
            <input v-model.number="form.remindBeforeMin" type="number" min="0" max="525600" class="w-full border border-gray-300 px-2 py-1" />
          </label>
        </div>

        <label class="block">
          <span class="block text-gray-600 mb-1">关联笔记（可选）</span>
          <select v-model="form.linkedDocId" class="w-full border border-gray-300 px-2 py-1 bg-white">
            <option value="">不关联笔记</option>
            <option v-for="doc in props.documents" :key="doc.id" :value="doc.id">
              {{ doc.title }}
            </option>
          </select>
        </label>

        <label class="block">
          <span class="block text-gray-600 mb-1">备注</span>
          <textarea v-model="form.notes" rows="2" class="w-full border border-gray-300 px-2 py-1" />
        </label>
      </div>

      <div class="flex items-center justify-between border-t border-gray-300 pt-2">
        <button
          v-if="props.initialEvent"
          type="button"
          class="border border-red-400 text-red-700 px-3 py-1 text-xs cursor-pointer"
          @click="emit('remove', props.initialEvent.id)"
        >
          删除
        </button>
        <span v-else />
        <div class="flex gap-2">
          <button type="button" class="border border-gray-300 px-3 py-1 text-xs cursor-pointer" @click="emit('close')">
            取消
          </button>
          <button type="button" class="border border-gray-700 bg-gray-900 text-white px-3 py-1 text-xs cursor-pointer" @click="handleSave">
            保存
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
