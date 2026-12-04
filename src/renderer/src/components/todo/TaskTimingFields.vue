<script setup lang="ts">
import type { TaskRepeat } from '../../../../shared/utils/taskTiming'

defineProps<{ scheduled: boolean }>()
const repeat = defineModel<TaskRepeat | null>('repeat', { required: true })
const reminder = defineModel<number | null>('reminder', { required: true })
const minutes = [0, 5, 10, 15, 30, 60, 120, 1440]
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <label class="grid gap-1">重复
      <select v-model="repeat" class="border border-gray-300 px-2 py-1">
        <option :value="null">不重复</option>
        <option value="daily">每天</option>
        <option value="weekdays">工作日</option>
        <option value="weekly">每周</option>
      </select>
    </label>
    <label v-if="scheduled" class="grid gap-1">桌面提醒
      <select v-model="reminder" class="border border-gray-300 px-2 py-1">
        <option :value="null">不提醒</option>
        <option v-for="value in minutes" :key="value" :value="value">
          {{ value === 0 ? '开始时' : value === 1440 ? '提前 1 天' : '提前 ' + value + ' 分钟' }}
        </option>
      </select>
    </label>
  </div>
</template>
