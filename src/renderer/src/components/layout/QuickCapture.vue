<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useOrganizerStore } from '../../stores/organizer.store'

const organizer = useOrganizerStore()
const draft = ref('')
const input = ref<HTMLTextAreaElement>()
watch(() => organizer.captureOpen, async open => { if (open) { await nextTick(); input.value?.focus() } })

async function capture() {
  const text = draft.value.trim()
  if (!text) return
  if (await organizer.change({ type: 'capture', text })) {
    draft.value = ''
    organizer.captureOpen = false
  }
}
</script>

<template>
  <div v-if="organizer.captureOpen" class="fixed inset-0 z-50 grid place-items-center bg-gray-200/70" @keydown.esc="organizer.captureOpen = false">
    <form class="w-[32rem] max-w-full border border-gray-300 bg-white p-4 space-y-3" role="dialog"
      aria-modal="true" aria-label="快速收集" @submit.prevent="capture">
      <div class="flex justify-between">
        <h2 class="font-semibold">快速收集</h2>
        <button type="button" @click="organizer.captureOpen = false">关闭</button>
      </div>
      <textarea ref="input" v-model="draft" rows="5" maxlength="20000" aria-label="收集内容"
        placeholder="记下想法、链接或待办…" class="w-full border border-gray-300 p-2"
        @keydown.ctrl.enter.prevent="capture" />
      <p v-if="organizer.error" class="text-red-700 text-sm" role="alert">{{ organizer.error }}</p>
      <button type="submit" class="border border-gray-400 px-3 py-1" :disabled="organizer.busy || !draft.trim()">存入收集箱</button>
    </form>
  </div>
</template>
