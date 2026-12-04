<script setup lang="ts">
import { computed } from 'vue'
import { useOrganizerStore } from '../../stores/organizer.store'
import { useWorkspaceStore } from '../../stores/workspace.store'

const organizer = useOrganizerStore()
const workspace = useWorkspaceStore()
const pins = computed(() => organizer.data.pinned.flatMap(id => {
  const doc = workspace.docById.get(id)
  return doc ? [doc] : []
}))
</script>

<template>
  <div v-if="pins.length || organizer.data.favorites.length" class="space-y-2 text-xs">
    <section v-if="pins.length" aria-label="置顶笔记">
      <h3 class="font-semibold">置顶笔记</h3>
      <ul>
        <li v-for="doc in pins" :key="doc.id" class="flex gap-2 py-1">
          <button class="flex-1 min-w-0 truncate text-left underline" :title="doc.relPath" @click="organizer.open(doc.id)">{{ doc.title }}</button>
          <button class="shrink-0 text-gray-600" :disabled="organizer.busy" @click="organizer.togglePin(doc.id)">取消置顶</button>
        </li>
      </ul>
    </section>
    <section v-if="organizer.data.favorites.length" aria-label="收藏">
      <h3 class="font-semibold">收藏</h3>
      <ul>
        <li v-for="item in organizer.data.favorites" :key="item.docId + (item.blockId ?? '')" class="flex gap-2 py-1">
          <button class="flex-1 min-w-0 truncate text-left underline" :disabled="!workspace.docById.has(item.docId)"
            @click="organizer.open(item.docId, item.blockId)">
            {{ workspace.docById.get(item.docId)?.title ?? '笔记已移除' }}{{ item.blockId ? ' · 段落' : '' }}
          </button>
          <button class="shrink-0 text-gray-600" :disabled="organizer.busy" @click="organizer.toggleFavorite(item.docId, item.blockId)">取消收藏</button>
        </li>
      </ul>
    </section>
  </div>
</template>
