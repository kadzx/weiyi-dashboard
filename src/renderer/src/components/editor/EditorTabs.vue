<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useEditorStore } from '../../stores/editor.store'
import { useWorkspaceStore } from '../../stores/workspace.store'

const editor = useEditorStore()
const workspace = useWorkspaceStore()
const strip = ref<HTMLElement>()
watch(() => editor.activeDoc?.id, async () => {
  await nextTick()
  strip.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
})
</script>

<template>
  <nav v-if="editor.tabs.length" ref="strip" role="tablist" aria-label="笔记标签"
    class="shrink-0 flex overflow-x-auto border-b border-slate-200 bg-slate-50">
    <div v-for="id in editor.tabs" :key="id" class="flex items-center shrink-0 border-r border-slate-200"
      :class="editor.activeDoc?.id === id ? 'bg-white text-blue-800' : 'text-slate-600 hover:bg-slate-100'">
      <button type="button" role="tab" :aria-selected="editor.activeDoc?.id === id"
        :title="workspace.docById.get(id)?.relPath" class="max-w-52 truncate px-3 py-2.5 text-xs"
        @click="editor.openReferenceTab(id)">
        {{ workspace.docById.get(id)?.title ?? (editor.activeDoc?.id === id ? editor.activeDoc.title : '已移除的笔记') }}
      </button>
      <button type="button" class="mr-1 rounded px-1.5 py-1 text-xs text-slate-500 hover:bg-slate-100"
        :aria-label="'关闭标签 ' + (workspace.docById.get(id)?.title ?? '')" @click="editor.closeTab(id)">×</button>
    </div>
  </nav>
</template>
