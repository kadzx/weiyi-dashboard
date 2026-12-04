<script setup lang="ts">
import { EditorContent } from '@tiptap/vue-3'
import { nextTick, onMounted, watch } from 'vue'
import { useNoteEditor } from '../editor/useNoteEditor'
import { useEditorStore } from '../stores/editor.store'

const props = defineProps<{ id: string; blockId?: string }>()
const store = useEditorStore()
const { editor } = useNoteEditor(true)
onMounted(() => { void store.loadPreview(props.id) })
watch([editor, () => store.activeDoc], async () => {
  const id = props.blockId
  if (!id || !store.activeDoc) return
  await nextTick()
  requestAnimationFrame(() => {
    const element = document.querySelector('[data-block-id="' + CSS.escape(id) + '"]')
    element?.classList.add('bg-yellow-100')
    element?.scrollIntoView({ block: 'center' })
  })
}, { flush: 'post' })
</script>

<template>
  <main class="h-screen flex flex-col bg-white">
    <header class="border-b border-gray-300 p-3 flex items-start gap-3 justify-between">
      <div class="min-w-0">
        <h1 class="text-base font-semibold truncate">{{ store.activeDoc?.title ?? '笔记预览' }}</h1>
        <p v-if="store.activeDoc" class="text-xs text-gray-500 break-all">{{ store.activeDoc.relPath }}</p>
      </div>
      <button v-if="store.activeDoc" class="border border-gray-300 px-2 py-1 text-xs shrink-0"
        @click="store.openPreviewInMain(props.blockId)">在主窗口打开</button>
    </header>
    <p v-if="store.errorMessage" class="p-3 text-sm text-red-700" role="alert">{{ store.errorMessage }}</p>
    <EditorContent v-if="store.activeDoc" :editor="editor" class="flex-1 overflow-auto p-4" />
  </main>
</template>
