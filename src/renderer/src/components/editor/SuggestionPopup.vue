<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { SuggestionPopupState } from '../../editor/extensions/SuggestionBridge'

const props = defineProps<{ state: SuggestionPopupState }>()
const list = ref<HTMLUListElement>()
const labels = { slash: '插入内容', wiki: '引用笔记', block: '引用块', milestone: '插入正数日' }

const positionStyle = computed(() => {
  const rect = props.state.rect
  if (!rect) return { top: '24px', left: '24px' }
  const remaining = window.innerHeight - rect.bottom
  const above = remaining < 280 && rect.top > remaining
  const space = above ? rect.top : remaining
  return {
    top: (above ? rect.top - 6 : rect.bottom + 6) + 'px',
    left: Math.max(8, Math.min(rect.left, window.innerWidth - 320)) + 'px',
    maxHeight: Math.max(50, Math.min(380, space - 14)) + 'px',
    transform: above ? 'translateY(-100%)' : undefined
  }
})

watch(() => props.state.selectedIndex, index => {
  list.value?.children[index]?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })
</script>

<template>
  <Teleport to="body">
    <div v-if="state.active" :data-suggestion="state.kind" class="note-command-popup" :style="positionStyle"
      :aria-label="labels[state.kind]">
      <header>
        <span>{{ labels[state.kind] }}</span>
        <kbd>Esc</kbd>
      </header>
      <p v-if="!state.items.length" class="px-3 py-3 text-sm text-slate-500">
        {{ state.kind === 'wiki' ? '找不到匹配的笔记，试试按标题或路径搜索。' : '没有匹配项' }}
      </p>
      <ul v-else ref="list" class="overflow-auto p-1.5">
        <li v-for="(item, index) in state.items" :key="item.id">
          <button type="button" class="note-command-option" :class="{ 'is-selected': index === state.selectedIndex }"
            @mousedown.prevent="state.choose?.(index)" @click="event => event.detail === 0 && state.choose?.(index)">
            <span v-if="item.icon" class="note-command-icon" aria-hidden="true">{{ item.icon }}</span>
            <span class="min-w-0">
              <span class="block truncate">{{ item.label }}</span>
              <span v-if="item.subtitle" class="block truncate text-xs text-slate-500">{{ item.subtitle }}</span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  </Teleport>
</template>
