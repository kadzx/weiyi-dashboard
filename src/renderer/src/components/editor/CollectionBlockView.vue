<script setup lang="ts">
import { computed } from 'vue'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/vue-3'
import { useOrganizerStore } from '../../stores/organizer.store'
import CollectionResults from './CollectionResults.vue'

const props = defineProps<NodeViewProps>()
const organizer = useOrganizerStore()
const id = computed(() => String(props.node.attrs.collectionId ?? ''))
const title = computed(() => organizer.data.collections.find(item => item.id === id.value)?.name ?? '智能清单')
</script>

<template>
  <NodeViewWrapper as="section" contenteditable="false" class="my-2 border border-gray-300 p-2">
    <strong class="block mb-1 text-sm">{{ title }}</strong>
    <CollectionResults :id="id" :read-only="!props.editor.isEditable" />
  </NodeViewWrapper>
</template>
