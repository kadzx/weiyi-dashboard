<script setup lang="ts">
import { ref } from 'vue'
import type { DocumentTree } from '../../../../shared/ipc-channels'
import type { TreeSelection } from '../../composables/useTreeActions'

const props = withDefaults(defineProps<{
  node: DocumentTree
  activeDocId: string | null
  depth?: number
}>(), { depth: 0 })
const emit = defineEmits<{ open: [id: string]; actions: [target: TreeSelection] }>()
const expanded = ref(true)
</script>

<template>
  <div class="text-xs">
    <div v-if="props.node.name" class="flex items-center gap-1 py-1"
      :style="{ paddingLeft: props.depth * 10 + 4 + 'px' }"
      @contextmenu.prevent="emit('actions', { kind: 'folder', path: props.node.path, title: props.node.name })">
      <button type="button" class="flex-1 text-left font-medium truncate" :aria-expanded="expanded"
        @click="expanded = !expanded">
        {{ expanded ? '▾' : '▸' }} {{ props.node.name }}
      </button>
      <button v-if="props.node.path.startsWith('notebooks')" type="button"
        class="px-1 border border-gray-300" :aria-label="props.node.name + '的操作'"
        @click="emit('actions', { kind: 'folder', path: props.node.path, title: props.node.name })">⋯</button>
    </div>
    <div v-if="expanded">
      <DocumentTreeNode v-for="folder in props.node.folders" :key="folder.path"
        :node="folder" :active-doc-id="props.activeDocId" :depth="props.depth + Number(Boolean(props.node.name))"
        @open="emit('open', $event)" @actions="emit('actions', $event)" />
      <div v-for="doc in props.node.documents" :key="doc.id"
        class="flex items-center gap-1 py-1" :class="doc.id === props.activeDocId ? 'bg-gray-200 font-semibold' : 'hover:bg-gray-100'"
        :style="{ paddingLeft: (props.depth + Number(Boolean(props.node.name))) * 10 + 6 + 'px' }"
        @contextmenu.prevent="emit('actions', { kind: 'doc', path: doc.relPath, title: doc.title, id: doc.id })">
        <button type="button" class="flex-1 text-left truncate" :title="doc.relPath" @click="emit('open', doc.id)">
          {{ doc.title }}
        </button>
        <button type="button" class="px-1 border border-gray-300" :aria-label="doc.title + '的操作'"
          @click="emit('actions', { kind: 'doc', path: doc.relPath, title: doc.title, id: doc.id })">⋯</button>
      </div>
    </div>
  </div>
</template>
