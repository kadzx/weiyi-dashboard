<script setup lang="ts">
import { EditorContent } from '@tiptap/vue-3'
import { computed, nextTick, ref, watch } from 'vue'
import { decorateBlock } from '../../editor/extensions/BlockMeta'
import { useNoteEditor } from '../../editor/useNoteEditor'
import { useOrganizerStore } from '../../stores/organizer.store'
import { useEditorStore } from '../../stores/editor.store'
import { useWorkspaceStore } from '../../stores/workspace.store'
import SuggestionPopup from './SuggestionPopup.vue'
import EditorTabs from './EditorTabs.vue'
import TableControls from './TableControls.vue'
import TablePicker from './TablePicker.vue'
import MathDialog from './MathDialog.vue'
import NoteHistoryPanel from './NoteHistoryPanel.vue'

const editorStore = useEditorStore()
const workspaceStore = useWorkspaceStore()
const organizer = useOrganizerStore()
const { editor, suggestionState, mathInput, closeMath, saveMath, tableAnchor, insertTable, closeTable, assignBlockIdToCurrentBlock } =
  useNoteEditor()

const showHistory = ref(false)
const viewport = ref<HTMLElement>()
const actionMenu = ref<HTMLDetailsElement>()
const folderLabel = computed(() => editorStore.activeDoc?.relPath.split('/').slice(0, -1).join(' / ') ?? '')
const scrollPositions = new Map<string, number>()
const scrollDocument = ref<string>()
watch(() => editorStore.activeDoc?.id, async (id, previous) => {
  if (previous && viewport.value) scrollPositions.set(previous, viewport.value.scrollTop)
  actionMenu.value?.removeAttribute('open')
  scrollDocument.value = id
  await nextTick()
  if (scrollDocument.value === id && viewport.value) viewport.value.scrollTop = id ? scrollPositions.get(id) ?? 0 : 0
}, { flush: 'sync' })
watch([() => editorStore.blockFocus, editor, () => editorStore.loading], async ([request, instance, loading]) => {
  if (!instance || loading) return
  await nextTick()
  if (editorStore.blockFocus?.sequence !== request?.sequence) return
  decorateBlock(instance, request?.id ?? null)
  if (!request) return
  const target = instance.view.dom.querySelector('.weiyi-block-focus')
  if (!target) { editorStore.setError('已打开笔记，但找不到引用块的位置'); return }
  target.scrollIntoView({ block: 'center' })
}, { immediate: true, flush: 'post' })
const titleDraft = ref('')
const tagInput = ref('')
const copiedHint = ref('')

watch(
  () => editorStore.activeDoc?.id,
  () => {
    titleDraft.value = editorStore.activeDoc?.title ?? ''
    copiedHint.value = ''
  },
  { immediate: true }
)

watch(
  () => editorStore.activeDoc?.title,
  next => {
    if (next !== undefined) titleDraft.value = next
  }
)

const saveBadge = computed(() => {
  switch (editorStore.saveStatus) {
    case 'dirty':
      return '未保存'
    case 'saving':
      return '保存中…'
    case 'saved':
      return '已保存'
    case 'conflict':
      return '存在冲突'
    case 'error':
      return '保存失败'
    default:
      return '已同步'
  }
})

function commitTitle() {
  if (!editorStore.activeDoc) return
  if (titleDraft.value.trim() && titleDraft.value.trim() !== editorStore.activeDoc.title) {
    void editorStore.renameActiveDoc(titleDraft.value)
  } else {
    titleDraft.value = editorStore.activeDoc.title
  }
}

function addTag() {
  const doc = editorStore.activeDoc
  const tag = tagInput.value.trim()
  if (!doc || !tag) return
  if (!doc.tags.includes(tag)) {
    void editorStore.updateTags([...doc.tags, tag])
  }
  tagInput.value = ''
}

function removeTag(tag: string) {
  const doc = editorStore.activeDoc
  if (!doc) return
  void editorStore.updateTags(doc.tags.filter(t => t !== tag))
}

async function favoriteCurrentBlock() {
  const doc = editorStore.activeDoc
  const blockId = assignBlockIdToCurrentBlock()
  if (!doc || !blockId || !(await editorStore.flush())) return
  if (organizer.favorite(doc.id, blockId) || await organizer.toggleFavorite(doc.id, blockId)) {
    copiedHint.value = '已收藏当前段落'
  }
}

function markCurrentBlockId() {
  const id = assignBlockIdToCurrentBlock()
  if (id) {
    copiedHint.value = `已标记块 ID: ^${id}`
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(`((${id}))`).catch(() => {})
    }
  } else {
    copiedHint.value = '请把光标放在段落或标题行中'
  }
}
</script>

<template>
  <section class="flex-1 min-w-0 flex flex-col bg-white overflow-hidden">
    <EditorTabs />
    <div v-if="!editorStore.activeDoc" class="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-sm text-gray-500">
      <p>当前未打开笔记，请从左侧选择或新建。</p>
      <div class="flex gap-2">
        <button
          type="button"
          class="border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-800 cursor-pointer"
          @click="workspaceStore.openDailyNote()"
        >
          打开今日日记
        </button>
      </div>
    </div>

    <template v-else>
      <header class="note-topline" :inert="editorStore.loading || editorStore.restoring || editorStore.windowClosing">
        <span class="min-w-0 truncate" :title="editorStore.activeDoc.relPath">{{ folderLabel }}</span>
        <div class="flex shrink-0 items-center gap-2">
          <span class="note-save-status" role="status">{{ saveBadge }}</span>
          <details ref="actionMenu" class="note-actions" @keydown.esc.prevent="actionMenu?.removeAttribute('open')"
            @focusout="event => { if (!actionMenu?.contains(event.relatedTarget as Node)) actionMenu?.removeAttribute('open') }">
            <summary aria-label="笔记操作" title="笔记操作">⋯</summary>
            <div class="note-action-list" @click="actionMenu?.removeAttribute('open')">
              <button type="button" @click="editorStore.flush()">立即保存</button>
              <button type="button" @click="showHistory = !showHistory">版本历史</button>
              <button type="button" @click="editorStore.exportMarkdown()">导出 Markdown</button>
              <button type="button" :disabled="organizer.busy" @click="organizer.togglePin(editorStore.activeDoc.id)">
                {{ organizer.data.pinned.includes(editorStore.activeDoc.id) ? '取消置顶' : '置顶' }}
              </button>
              <button type="button" :disabled="organizer.busy" @click="organizer.toggleFavorite(editorStore.activeDoc.id)">
                {{ organizer.favorite(editorStore.activeDoc.id) ? '取消收藏' : '收藏笔记' }}
              </button>
              <button type="button" :disabled="organizer.busy" @click="favoriteCurrentBlock">收藏当前段落</button>
              <button type="button" @click="markCurrentBlockId">复制块引用</button>
            </div>
          </details>
        </div>
      </header>

      <div v-if="editorStore.externalChangePending || editorStore.errorMessage" role="alert"
        class="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
        <span>{{ editorStore.errorMessage || '磁盘上的文件已被外部修改' }}</span>
        <div class="flex shrink-0 gap-3">
          <button type="button" class="underline" @click="editorStore.reloadActiveFromDisk()">重新加载</button>
          <button v-if="editorStore.saveStatus === 'conflict'" type="button" class="underline"
            @click="editorStore.forceSaveOverConflict()">覆盖保存</button>
        </div>
      </div>

      <div ref="viewport" class="note-canvas flex-1 overflow-auto" :inert="editorStore.loading || editorStore.restoring || editorStore.windowClosing">
        <div class="note-page">
          <input v-model="titleDraft" type="text" aria-label="笔记标题" class="note-title"
            :disabled="Boolean(editorStore.activeDoc.dailyDate)" @blur="commitTitle" @keydown.enter.prevent="commitTitle"
            @keydown.esc="titleDraft = editorStore.activeDoc.title; ($event.target as HTMLInputElement).blur()" />
          <div class="note-tags">
            <span v-for="tag in editorStore.activeDoc.tags" :key="tag">
              {{ tag }}<button type="button" :aria-label="'移除标签 ' + tag" @click="removeTag(tag)">×</button>
            </span>
            <input v-model="tagInput" type="text" aria-label="添加标签" placeholder="+ 标签" @keydown.enter.prevent="addTag" />
          </div>
          <p v-if="copiedHint" class="mb-2 text-xs text-slate-500" role="status">{{ copiedHint }}</p>
          <EditorContent v-if="editor" :editor="editor" />
          <TableControls v-if="editor && !editorStore.loading && !editorStore.restoring && !editorStore.windowClosing" :editor="editor" />
        </div>
      </div>
    </template>

    <SuggestionPopup :state="suggestionState" />
    <TablePicker v-if="tableAnchor" :anchor="tableAnchor" @insert="insertTable" @close="closeTable" />
    <MathDialog v-if="mathInput" :input="mathInput" @close="closeMath" @save="saveMath" />
    <NoteHistoryPanel v-if="showHistory && editorStore.activeDoc" @close="showHistory = false" />
  </section>
</template>
