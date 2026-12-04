<script setup lang="ts">
import NoteRelations from './NoteRelations.vue'
import { useEditorStore } from '../../stores/editor.store'
import { useWorkspaceStore } from '../../stores/workspace.store'

const editorStore = useEditorStore()
const workspaceStore = useWorkspaceStore()

function openSource(docId: string, blockId: string | null) {
  return editorStore.openReferenceTab(docId, blockId ?? undefined)
}
</script>

<template>
  <aside class="w-48 xl:w-60 shrink-0 border-l border-slate-200 bg-slate-50/60 flex flex-col overflow-hidden">
    <div class="border-b border-gray-300 px-3 py-2 flex items-center justify-between">
      <span class="text-xs font-semibold text-gray-700">右侧辅助栏</span>
      <button
        type="button"
        class="border border-gray-300 bg-white px-1.5 py-0.5 text-xs text-gray-600 cursor-pointer"
        @click="workspaceStore.toggleRightSidebar()"
      >
        收起
      </button>
    </div>

    <div class="flex-1 overflow-y-auto p-3 space-y-4">
      <section>
        <h3 class="text-xs font-semibold text-gray-700 mb-2">
          反向链接 ({{ editorStore.backlinks.length }})
        </h3>
        <div v-if="editorStore.backlinks.length === 0" class="text-xs text-gray-500">
          暂无反向引用
        </div>
        <ul v-else class="space-y-2">
          <li
            v-for="(entry, index) in editorStore.backlinks"
            :key="`${entry.link.sourceDocId}-${entry.link.line}-${index}`"
            class="border border-gray-300 bg-white p-2 text-xs"
          >
            <button
              type="button"
              class="font-medium text-blue-700 underline text-left cursor-pointer"
              @click="openSource(entry.link.sourceDocId, entry.link.sourceBlockId)"
            >
              {{ entry.sourceTitle }} (L{{ entry.link.line }})
            </button>
            <div v-if="entry.contextLine" class="mt-1 text-gray-600 break-words">
              {{ entry.contextLine }}
            </div>
          </li>
        </ul>
      </section>

      <NoteRelations v-if="editorStore.activeDoc" :doc-id="editorStore.activeDoc.id" :title="editorStore.activeDoc.title" />
      <section class="border-t border-gray-300 pt-3">
        <h3 class="text-xs font-semibold text-gray-700 mb-2">
          文档大纲 ({{ editorStore.outline.length }})
        </h3>
        <div v-if="editorStore.outline.length === 0" class="text-xs text-gray-500">
          暂无标题
        </div>
        <ul v-else class="space-y-1">
          <li
            v-for="item in editorStore.outline"
            :key="item.index"
            class="text-xs text-gray-700 truncate"
            :style="{ paddingLeft: `${(item.level - 1) * 10}px` }"
          >
            H{{ item.level }} · {{ item.text }}
          </li>
        </ul>
      </section>
    </div>
  </aside>
</template>
