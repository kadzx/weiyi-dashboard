<script setup lang="ts">
import { ref, watch } from 'vue'
import { useEditorStore } from '../../stores/editor.store'
import { useOrganizerStore } from '../../stores/organizer.store'
const props = defineProps<{ docId: string; title: string }>()
const organizer = useOrganizerStore()
const editor = useEditorStore()
const tab = ref<'mentions' | 'graph' | ''>('')
watch([() => props.docId, () => editor.activeDoc?.revision, tab], () => { if (tab.value) void organizer.loadRelations(props.docId) })
</script>

<template>
  <section class="border-t border-gray-300 pt-2 space-y-2 text-xs">
    <div class="flex gap-2">
      <button class="border border-gray-300 px-2 py-1" :aria-expanded="tab === 'mentions'" @click="tab = tab === 'mentions' ? '' : 'mentions'">提及</button>
      <button class="border border-gray-300 px-2 py-1" :aria-expanded="tab === 'graph'" @click="tab = tab === 'graph' ? '' : 'graph'">局部关系图</button>
    </div>
    <p v-if="tab && organizer.relationsBusy">正在查找关联笔记…</p>
    <template v-else-if="tab === 'mentions'">
      <p v-if="!organizer.mentions.length" class="text-gray-500">没有找到未链接的提及。</p>
      <article v-for="hit in organizer.mentions" :key="hit.sourceId + ':' + hit.line" class="border border-gray-300 bg-white p-2 space-y-1">
        <button class="text-left font-medium underline" :title="hit.path" @click="organizer.open(hit.sourceId, undefined, true)">{{ hit.title }} · 第 {{ hit.line }} 行</button>
        <p class="break-words">{{ hit.context }}</p>
        <button class="border border-gray-300 px-1" :disabled="organizer.busy" @click="organizer.link(props.docId, hit)">转为双链</button>
      </article>
    </template>
    <div v-else-if="tab === 'graph' && organizer.graph" class="border border-gray-300 bg-white p-2 space-y-2" aria-label="局部关系图">
      <div class="text-center space-y-1">
        <div class="text-gray-500">引用当前笔记</div>
        <div class="flex flex-wrap justify-center gap-1">
          <button v-for="node in organizer.graph.incoming" :key="node.docId" :title="node.path"
            class="border border-gray-300 px-1 truncate max-w-full" @click="organizer.open(node.docId, undefined, true)">{{ node.title }} · {{ node.count }}</button>
          <span v-if="!organizer.graph.incoming.length">无</span>
        </div>
        <div aria-hidden="true">↓</div>
        <div class="border border-gray-500 bg-gray-100 px-1 py-1 font-semibold break-words">{{ props.title }}</div>
        <div aria-hidden="true">↓</div>
        <div class="text-gray-500">当前笔记引用</div>
        <div class="flex flex-wrap justify-center gap-1">
          <button v-for="node in organizer.graph.outgoing" :key="node.docId" :title="node.path"
            class="border border-gray-300 px-1 truncate max-w-full" @click="organizer.open(node.docId, undefined, true)">{{ node.title }} · {{ node.count }}</button>
          <span v-if="!organizer.graph.outgoing.length">无</span>
        </div>
      </div>
    </div>
  </section>
</template>
