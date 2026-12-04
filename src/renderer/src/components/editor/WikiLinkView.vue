<script setup lang="ts">
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/vue-3'
import { computed } from 'vue'
import { wikiTarget } from '../../../../shared/utils/wiki-links'
import { useEditorStore } from '../../stores/editor.store'
import { useWorkspaceStore } from '../../stores/workspace.store'

const props = defineProps<NodeViewProps>()
const editorStore = useEditorStore()
const workspaceStore = useWorkspaceStore()

const reference = computed(() => wikiTarget(String(props.node.attrs.target ?? '')))
const target = computed(() => reference.value.target)
const match = computed(() => workspaceStore.resolveWikiTarget(target.value))

function openTarget(event: MouseEvent) {
  void editorStore.followReference(target.value, event.altKey)
}
</script>

<template>
  <NodeViewWrapper as="span" class="inline-block align-baseline">
    <button
      type="button"
      class="inline-flex items-center border px-1 py-0 text-xs underline cursor-pointer"
      :class="match ? 'border-blue-300 bg-blue-50 text-blue-800' : 'border-dashed border-gray-400 bg-gray-50 text-gray-700'"
      :title="match ? match.relPath + ' · 点击打开标签，Alt+点击预览' : '引用目标不存在，或有多篇同名笔记'"
      @click.prevent="openTarget"
    >
      [[{{ match?.title || reference.label || target }}]]
    </button>
  </NodeViewWrapper>
</template>
