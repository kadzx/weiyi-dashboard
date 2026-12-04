<script setup lang="ts">
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/vue-3'
import { computed, onMounted, watch } from 'vue'
import { useEditorStore } from '../../stores/editor.store'

const props = defineProps<NodeViewProps>()
const editorStore = useEditorStore()

const blockId = computed(() => String(props.node.attrs.blockId ?? ''))
const block = computed(() => editorStore.blockCache[blockId.value] ?? null)
const previewText = computed(() => {
  if (!block.value) return `((${blockId.value}))`
  const text = block.value.content.trim()
  return text.length > 36 ? text.slice(0, 36) + '…' : text || `((${blockId.value}))`
})

onMounted(() => {
  if (blockId.value) void editorStore.resolveBlock(blockId.value)
})

watch(blockId, id => {
  if (id) void editorStore.resolveBlock(id)
})

async function jumpToSource(event: MouseEvent) {
  const resolved = block.value ?? (await editorStore.resolveBlock(blockId.value))
  if (!resolved) { editorStore.setError('引用的段落已被删除或尚未建立索引'); return }
  if (event.altKey) await editorStore.previewBlock(resolved)
  else await editorStore.openReferenceTab(resolved.docId, resolved.id)
}
</script>

<template>
  <NodeViewWrapper as="span" class="inline-block align-baseline">
    <button
      type="button"
      class="inline-flex items-center border border-gray-400 bg-gray-100 px-1 py-0 text-xs text-gray-800 cursor-pointer"
      :title="block ? `来自块 ${blockId} · 点击打开标签，Alt+点击预览` : blockId"
      @click.prevent="jumpToSource"
    >
      (({{ previewText }}))
    </button>
  </NodeViewWrapper>
</template>
