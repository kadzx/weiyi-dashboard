<script setup lang="ts">
interface Props {
  count: number
}

const props = defineProps<Props>()

const emit = defineEmits<{
  postpone: []
}>()
</script>

<template>
  <div
    v-if="props.count > 0"
    class="border border-amber-400 bg-amber-50 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-900"
  >
    <span>有 {{ props.count }} 条逾期未完成待办，可一键顺延至今日。</span>
    <button
      type="button"
      class="border border-amber-500 bg-white px-2.5 py-1 font-medium cursor-pointer shrink-0"
      @click="emit('postpone')"
    >
      一键顺延至今日
    </button>
  </div>
</template>
