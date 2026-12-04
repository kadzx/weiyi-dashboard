<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import type { DocumentInfo, Input, MilestoneSummary } from '../../../../shared/ipc-channels'
import { localDate } from '../../../../shared/utils/dates'

interface Props {
  open: boolean
  initial: MilestoneSummary | null
  documents: DocumentInfo[]
}

const props = defineProps<Props>()

const emit = defineEmits<{
  close: []
  submit: [payload: Input<'milestone:upsert'>]
}>()

const form = reactive({
  title: '',
  icon: '📌',
  startDate: localDate(),
  includeStartDay: true,
  isPinned: true,
  linkedTag: '',
  linkedDocId: '',
  remindMilestones: true
})
const validationError = ref('')

watch(
  () => [props.open, props.initial] as const,
  () => {
    validationError.value = ''
    if (props.initial) {
      form.title = props.initial.title
      form.icon = props.initial.icon
      form.startDate = props.initial.startDate
      form.includeStartDay = props.initial.includeStartDay
      form.isPinned = props.initial.isPinned
      form.linkedTag = props.initial.linkedTag ?? ''
      form.linkedDocId = props.initial.linkedDocId ?? ''
      form.remindMilestones = props.initial.remindMilestones
    } else {
      form.title = ''
      form.icon = '📌'
      form.startDate = localDate()
      form.includeStartDay = true
      form.isPinned = true
      form.linkedTag = ''
      form.linkedDocId = ''
      form.remindMilestones = true
    }
  },
  { immediate: true }
)

function handleSubmit() {
  if (!form.title.trim()) {
    validationError.value = '请输入纪念日名称'
    return
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.startDate)) {
    validationError.value = '请选择有效的起始日期'
    return
  }
  emit('submit', {
    id: props.initial?.id,
    title: form.title.trim(),
    icon: form.icon.trim() || '📌',
    startDate: form.startDate,
    includeStartDay: form.includeStartDay,
    isPinned: form.isPinned,
    linkedTag: form.linkedTag.trim() ? form.linkedTag.trim() : null,
    linkedDocId: form.linkedDocId || null,
    remindMilestones: form.remindMilestones
  })
}
</script>

<template>
  <div v-if="props.open" class="fixed inset-0 z-50 bg-black/25 flex items-center justify-center p-4">
    <div class="w-full max-w-md border border-gray-400 bg-white p-4 space-y-3 text-sm">
      <div class="flex items-center justify-between border-b border-gray-300 pb-2">
        <h3 class="font-semibold">{{ props.initial ? '编辑正数日' : '新建正数日' }}</h3>
        <button type="button" class="text-xs border border-gray-300 px-2 py-0.5 cursor-pointer" @click="emit('close')">
          关闭
        </button>
      </div>

      <div v-if="validationError" class="border border-red-400 bg-red-50 px-2 py-1 text-xs text-red-700">
        {{ validationError }}
      </div>

      <div class="space-y-2 text-xs">
        <label class="block">
          <span class="block text-gray-600 mb-1">标题</span>
          <input v-model="form.title" type="text" class="w-full border border-gray-300 px-2 py-1" placeholder="例如：坚持每日阅读" />
        </label>

        <div class="grid grid-cols-2 gap-2">
          <label class="block">
            <span class="block text-gray-600 mb-1">图标 (Emoji)</span>
            <input v-model="form.icon" type="text" maxlength="8" class="w-full border border-gray-300 px-2 py-1" />
          </label>
          <label class="block">
            <span class="block text-gray-600 mb-1">起始日期</span>
            <input v-model="form.startDate" type="date" class="w-full border border-gray-300 px-2 py-1" />
          </label>
        </div>

        <label class="block">
          <span class="block text-gray-600 mb-1">关联笔记标签（不含 #）</span>
          <input v-model="form.linkedTag" type="text" class="w-full border border-gray-300 px-2 py-1" placeholder="例如：阅读" />
        </label>

        <label class="block">
          <span class="block text-gray-600 mb-1">关联文档（可选）</span>
          <select v-model="form.linkedDocId" class="w-full border border-gray-300 px-2 py-1 bg-white">
            <option value="">不关联特定文档</option>
            <option v-for="doc in props.documents" :key="doc.id" :value="doc.id">
              {{ doc.title }} ({{ doc.relPath }})
            </option>
          </select>
        </label>

        <div class="flex flex-col gap-1.5 pt-1">
          <label class="flex items-center gap-2">
            <input v-model="form.includeStartDay" type="checkbox" />
            <span>包含起始日（当天记为第 1 天）</span>
          </label>
          <label class="flex items-center gap-2">
            <input v-model="form.isPinned" type="checkbox" />
            <span>置顶到侧边栏</span>
          </label>
          <label class="flex items-center gap-2">
            <input v-model="form.remindMilestones" type="checkbox" />
            <span>百日 / 周年关键节点通知提醒</span>
          </label>
        </div>
      </div>

      <div class="flex justify-end gap-2 border-t border-gray-300 pt-2">
        <button type="button" class="border border-gray-300 px-3 py-1 text-xs cursor-pointer" @click="emit('close')">
          取消
        </button>
        <button type="button" class="border border-gray-700 bg-gray-900 text-white px-3 py-1 text-xs cursor-pointer" @click="handleSubmit">
          保存
        </button>
      </div>
    </div>
  </div>
</template>
