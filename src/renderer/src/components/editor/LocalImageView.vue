<script setup lang="ts">
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/vue-3'
import { computed } from 'vue'
import { resolveMediaUrl } from '../../../../shared/utils/milestone'
import { useWorkspaceStore } from '../../stores/workspace.store'

const props = defineProps<NodeViewProps>()
const workspaceStore = useWorkspaceStore()

const relSrc = computed(() => String(props.node.attrs.src ?? ''))
const altText = computed(() => String(props.node.attrs.alt ?? ''))
const resolvedUrl = computed(() => resolveMediaUrl(workspaceStore.mediaBaseUrl, relSrc.value))
</script>

<template>
  <NodeViewWrapper as="div" class="my-2 border border-gray-300 bg-gray-50 p-2">
    <img
      v-if="resolvedUrl"
      :src="resolvedUrl"
      :alt="altText"
      class="max-h-96 max-w-full border border-gray-200 bg-white"
    />
    <div v-else class="text-xs text-gray-500">媒体服务未就绪：{{ relSrc }}</div>
    <div class="mt-1 flex items-center justify-between text-xs text-gray-500">
      <span class="truncate">{{ relSrc }}</span>
      <button
        type="button"
        class="border border-gray-300 bg-white px-1.5 py-0.5 text-xs text-gray-700 cursor-pointer"
        @click="props.deleteNode()"
      >
        移除
      </button>
    </div>
  </NodeViewWrapper>
</template>
