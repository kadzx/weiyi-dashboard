<script setup lang="ts">
import { computed } from 'vue'
import type { SuggestionPopupState } from '../../editor/extensions/SuggestionBridge'

interface Props {
  state: SuggestionPopupState
}

const props = defineProps<Props>()

const kindLabel = computed(() => {
  if (props.state.kind === 'wiki') return '引用文档 [['
  if (props.state.kind === 'block') return '引用块 (('
  return '插入正数日 {{day:'
})

const positionStyle = computed(() => {
  if (!props.state.rect) return { top: '120px', left: '260px' }
  const top = Math.min(window.innerHeight - 240, Math.max(12, props.state.rect.top))
  const left = Math.min(window.innerWidth - 340, Math.max(12, props.state.rect.left))
  return { top: `${top}px`, left: `${left}px` }
})
</script>

<template>
  <div
    v-if="props.state.active"
    :data-suggestion="props.state.kind"
    class="fixed z-50 w-80 border border-gray-400 bg-white text-sm"
    :style="positionStyle"
  >
    <div class="border-b border-gray-300 bg-gray-100 px-2 py-1 text-xs text-gray-600 flex justify-between">
      <span>{{ kindLabel }}</span>
      <span>Esc 关闭</span>
    </div>
    <div v-if="props.state.items.length === 0" class="p-2 text-xs text-gray-500">
      {{ props.state.kind === 'wiki' ? '没有匹配的其他笔记，请试试标题或笔记本路径。' : '无匹配候选项' }}
    </div>
    <ul v-else class="max-h-56 overflow-y-auto divide-y divide-gray-200">
      <li
        v-for="(item, index) in props.state.items"
        :key="item.id"
      >
        <button
          type="button"
          class="w-full text-left px-2 py-1.5 cursor-pointer"
          :class="index === props.state.selectedIndex ? 'bg-gray-200 font-medium' : 'bg-white hover:bg-gray-50'"
          @mousedown.prevent="props.state.choose?.(index)"
        >
          <div class="truncate text-gray-900">{{ item.label }}</div>
          <div v-if="item.subtitle" class="truncate text-xs text-gray-500">{{ item.subtitle }}</div>
        </button>
      </li>
    </ul>
  </div>
</template>
