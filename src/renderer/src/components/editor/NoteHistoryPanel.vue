<script setup lang="ts">
import { ref } from 'vue'
import { useNoteHistory } from '../../composables/useNoteHistory'

const emit = defineEmits<{ close: [] }>()
const { entries, selected, difference, busy, error, select, restore } = useNoteHistory()
const confirming = ref(false)

function label(value: string) {
  return value.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3 $4:$5:$6')
}
</script>

<template>
  <section class="border-b border-gray-300 p-3 text-sm space-y-2" aria-label="笔记版本历史">
    <header class="flex justify-between">
      <strong>版本历史</strong>
      <button class="border border-gray-300 px-2" @click="emit('close')">关闭</button>
    </header>
    <p class="text-xs text-slate-500">每篇笔记保留最近 5 个历史版本。</p>
    <p v-if="error" role="alert" class="text-red-700">{{ error }}</p>
    <p v-if="!entries.length">这篇笔记还没有历史版本。</p>
    <select v-else class="border border-gray-300 p-1" :value="selected ?? ''" aria-label="选择版本"
      @change="confirming = false; select(($event.target as HTMLSelectElement).value)">
      <option value="" disabled>选择保存时间</option>
      <option v-for="entry in entries" :key="entry.key" :value="entry.key">{{ label(entry.timestamp) }}</option>
    </select>
    <template v-if="selected">
      <div class="grid grid-cols-2 gap-2">
        <div><div>历史版本的改动</div><pre class="max-h-36 overflow-auto whitespace-pre-wrap border p-2">{{ difference.before }}</pre></div>
        <div><div>当前版本的改动</div><pre class="max-h-36 overflow-auto whitespace-pre-wrap border p-2">{{ difference.after }}</pre></div>
      </div>
      <button v-if="!confirming" class="border border-gray-300 px-2" @click="confirming = true">恢复此版本</button>
      <button v-else class="border border-gray-300 px-2" :disabled="busy" @click="restore().then(() => { confirming = false })">确认恢复，保留当前版本</button>
    </template>
  </section>
</template>
