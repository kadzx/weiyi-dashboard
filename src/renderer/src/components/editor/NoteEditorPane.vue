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
import NoteHistoryPanel from './NoteHistoryPanel.vue'

const editorStore = useEditorStore()
const workspaceStore = useWorkspaceStore()
const organizer = useOrganizerStore()
const collection = ref('')
const { editor, suggestionState, insertDocumentReference, insertMediaFromFileDialog, assignBlockIdToCurrentBlock } =
  useNoteEditor()

const showHistory = ref(false)
const viewport = ref<HTMLElement>()
const scrollPositions = new Map<string, number>()
const scrollDocument = ref<string>()
watch(() => editorStore.activeDoc?.id, async (id, previous) => {
  if (previous && viewport.value) scrollPositions.set(previous, viewport.value.scrollTop)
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

function insertCollection() {
  if (!collection.value) return
  editor.value?.chain().focus().insertContent({ type: 'collectionBlock', attrs: { collectionId: collection.value } }).run()
  collection.value = ''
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
      <header class="border-b border-gray-300 px-4 py-2 space-y-2" :inert="editorStore.loading || editorStore.restoring">
        <div class="flex items-center gap-2">
          <input
            v-model="titleDraft"
            type="text"
            class="flex-1 min-w-0 border border-gray-300 px-2 py-1 text-base font-semibold text-gray-900"
            :disabled="Boolean(editorStore.activeDoc.dailyDate)"
            @blur="commitTitle"
            @keydown.enter.prevent="commitTitle"
          />
          <span class="border border-gray-300 bg-gray-50 px-2 py-1 text-xs text-gray-600 shrink-0">
            {{ saveBadge }}
          </span>
          <button
            type="button"
            class="border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700 cursor-pointer shrink-0"
            @click="editorStore.flush()"
          >
            保存
          </button>
          <button
            v-if="!workspaceStore.rightSidebarOpen"
            type="button"
            class="border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700 cursor-pointer shrink-0"
            @click="workspaceStore.toggleRightSidebar()"
          >
            辅助栏
          </button>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
          <span class="truncate">{{ editorStore.activeDoc.relPath }} · ID: {{ editorStore.activeDoc.id }}</span>
          <div class="flex flex-wrap items-center gap-1">
            <span
              v-for="tag in editorStore.activeDoc.tags"
              :key="tag"
              class="inline-flex items-center gap-1 border border-gray-300 bg-gray-50 px-1.5 py-0.5 text-gray-700"
            >
              #{{ tag }}
              <button type="button" class="text-gray-500 cursor-pointer" @click="removeTag(tag)">×</button>
            </span>
            <input
              v-model="tagInput"
              type="text"
              placeholder="+ 标签"
              class="w-20 border border-gray-300 px-1.5 py-0.5 text-xs text-gray-800"
              @keydown.enter.prevent="addTag"
            />
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1 pt-1 border-t border-gray-200 text-xs">
          <button
            type="button"
            class="border border-gray-300 px-2 py-0.5 bg-white cursor-pointer"
            @click="editor?.chain().focus().toggleHeading({ level: 2 }).run()"
          >
            H2
          </button>
          <button
            type="button"
            class="border border-gray-300 px-2 py-0.5 bg-white cursor-pointer"
            @click="editor?.chain().focus().toggleBold().run()"
          >
            加粗
          </button>
          <button
            type="button"
            class="border border-gray-300 px-2 py-0.5 bg-white cursor-pointer"
            @click="editor?.chain().focus().toggleTaskList().run()"
          >
            待办
          </button>
          <button
            type="button"
            class="border border-gray-300 px-2 py-0.5 bg-white cursor-pointer"
            @click="editor?.chain().focus().toggleBulletList().run()"
          >
            列表
          </button>
          <button
            type="button"
            class="border border-gray-300 px-2 py-0.5 bg-white cursor-pointer"
            @click="editor?.chain().focus().toggleCodeBlock().run()"
          >
            代码块
          </button>
          <button type="button" class="border border-gray-300 px-2 py-0.5 bg-white cursor-pointer"
            @click="insertDocumentReference()">引用笔记</button>
          <button
            type="button"
            class="border border-gray-300 px-2 py-0.5 bg-white cursor-pointer"
            @click="insertMediaFromFileDialog()"
          >
            插入图片/视频
          </button>
          <button
            type="button"
            class="border border-gray-300 px-2 py-0.5 bg-white cursor-pointer"
            @click="markCurrentBlockId"
          >
            标记块ID
          </button>
          <button type="button" class="border border-gray-300 px-2 py-0.5 bg-white cursor-pointer"
            @click="editorStore.exportMarkdown()">导出 Markdown</button>
          <button type="button" class="border border-gray-300 px-2 py-0.5" @click="showHistory = !showHistory">版本历史</button>
          <button type="button" class="border border-gray-300 px-2 py-0.5" :disabled="organizer.busy"
            @click="organizer.togglePin(editorStore.activeDoc.id)">{{ organizer.data.pinned.includes(editorStore.activeDoc.id) ? '取消置顶' : '置顶' }}</button>
          <button type="button" class="border border-gray-300 px-2 py-0.5" :disabled="organizer.busy"
            @click="organizer.toggleFavorite(editorStore.activeDoc.id)">{{ organizer.favorite(editorStore.activeDoc.id) ? '取消收藏' : '收藏笔记' }}</button>
          <button type="button" class="border border-gray-300 px-2 py-0.5" :disabled="organizer.busy" @click="favoriteCurrentBlock">收藏当前段落</button>
          <select v-if="organizer.data.collections.length" v-model="collection" class="border border-gray-300 text-xs"
            aria-label="插入智能清单" @change="insertCollection">
            <option value="">插入智能清单</option>
            <option v-for="item in organizer.data.collections" :key="item.id" :value="item.id">{{ item.name }}</option>
          </select>
          <span v-if="copiedHint" class="text-gray-600 ml-2">{{ copiedHint }}</span>
        </div>

        <div
          v-if="editorStore.externalChangePending || editorStore.errorMessage"
          class="border border-amber-400 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 flex items-center justify-between gap-2"
        >
          <span>{{ editorStore.errorMessage || '磁盘上的文件已被外部修改' }}</span>
          <div class="flex gap-2 shrink-0">
            <button
              type="button"
              class="border border-gray-400 bg-white px-2 py-0.5 cursor-pointer"
              @click="editorStore.reloadActiveFromDisk()"
            >
              重新加载
            </button>
            <button
              v-if="editorStore.saveStatus === 'conflict'"
              type="button"
              class="border border-gray-400 bg-white px-2 py-0.5 cursor-pointer"
              @click="editorStore.forceSaveOverConflict()"
            >
              覆盖保存
            </button>
          </div>
        </div>
      </header>

      <div ref="viewport" class="flex-1 overflow-y-auto px-6 py-4">
        <EditorContent v-if="editor" :editor="editor" />
      </div>
    </template>

    <SuggestionPopup :state="suggestionState" />
    <NoteHistoryPanel v-if="showHistory && editorStore.activeDoc" @close="showHistory = false" />
  </section>
</template>
