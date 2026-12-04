import { computed, ref, watch } from 'vue'
import type { HistoryEntry } from '../../../shared/ipc-channels'
import { historyApi } from '../api/history.api'
import { splitFrontmatter } from '../editor/markdownCodec'
import { useEditorStore } from '../stores/editor.store'

export function useNoteHistory() {
  const editor = useEditorStore()
  const entries = ref<HistoryEntry[]>([])
  const selected = ref<string>()
  const version = ref('')
  const busy = ref(false)
  const error = ref('')
  let request = 0

  const difference = computed(() => {
    const oldLines = splitFrontmatter(version.value).body.split('\n')
    const newLines = editor.bodyMarkdown.split('\n')
    let start = 0
    while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start++
    let tail = 0
    while (tail < oldLines.length - start && tail < newLines.length - start &&
      oldLines[oldLines.length - 1 - tail] === newLines[newLines.length - 1 - tail]) tail++
    return {
      before: oldLines.slice(start, oldLines.length - tail).join('\n'),
      after: newLines.slice(start, newLines.length - tail).join('\n')
    }
  })

  async function load() {
    request++
    selected.value = undefined
    version.value = ''
    entries.value = []
    error.value = ''
    const id = editor.activeDoc?.id
    if (!id) return
    const serial = request
    try {
      const result = await historyApi.list(id)
      if (serial === request) entries.value = result
    } catch (cause) {
      if (serial === request) error.value = cause instanceof Error ? cause.message : '无法读取历史'
    }
  }

  async function select(key: string) {
    const id = editor.activeDoc?.id
    if (!id) return
    const serial = ++request
    error.value = ''
    selected.value = undefined
    try {
      const content = await historyApi.read(id, key)
      if (serial === request) { version.value = content; selected.value = key }
    } catch (cause) {
      if (serial === request) error.value = cause instanceof Error ? cause.message : '无法读取版本'
    }
  }

  async function restore() {
    const id = editor.activeDoc?.id
    const key = selected.value
    if (busy.value || !id || !key) return
    busy.value = true
    error.value = ''
    try {
      if (await editor.restoreHistoryVersion(id, key)) await load()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '恢复版本失败'
    } finally { busy.value = false }
  }

  watch(() => editor.activeDoc?.id, load, { immediate: true })
  return { entries, selected, difference, busy, error, select, restore }
}
