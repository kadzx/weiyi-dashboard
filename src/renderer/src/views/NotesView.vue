<script setup lang="ts">
import { ref } from 'vue'
import FavoritePanel from '../components/tree/FavoritePanel.vue'
import CollectionResults from '../components/editor/CollectionResults.vue'
import { useOrganizerStore } from '../stores/organizer.store'
import { useEditorStore } from '../stores/editor.store'
import { useWorkspaceStore } from '../stores/workspace.store'
import { useTreeActions } from '../composables/useTreeActions'
import NoteEditorPane from '../components/editor/NoteEditorPane.vue'
import RightInfoSidebar from '../components/editor/RightInfoSidebar.vue'
import PinnedMilestones from '../components/milestone/PinnedMilestones.vue'
import DocumentTreeNode from '../components/tree/DocumentTreeNode.vue'

const workspace = useWorkspaceStore()
const organizer = useOrganizerStore()
const editor = useEditorStore()
const { selection, mode, name, parent, busy, error, relative, folderOptions, expectedCount,
  select, start, createAtRoot, confirm } = useTreeActions()
const search = ref('')
const showTrash = ref(false)
const selectedCollection = ref('')

function toggleTrash() {
  showTrash.value = !showTrash.value
  if (showTrash.value) void workspace.loadTrash()
}
</script>

<template>
  <div class="flex-1 min-w-0 flex overflow-hidden">
    <aside v-show="workspace.leftSidebarOpen" id="note-directory-panel" aria-label="笔记目录" class="w-52 xl:w-60 shrink-0 border-r border-slate-200 bg-slate-50/60 flex flex-col overflow-hidden">
      <PinnedMilestones />
      <div class="max-h-48 overflow-auto px-2 pt-1"><FavoritePanel /></div>
      <section v-if="organizer.data.collections.length" class="border-b border-gray-300 p-2 text-xs max-h-40 overflow-auto">
        <select v-model="selectedCollection" aria-label="侧栏智能清单" class="w-full border border-gray-300 p-1">
          <option value="">智能清单</option>
          <option v-for="item in organizer.data.collections" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
        <CollectionResults v-if="organizer.data.collections.some(item => item.id === selectedCollection)" :id="selectedCollection" />
      </section>
      <div class="border-b border-gray-300 p-2 space-y-2 text-xs">
        <div class="grid grid-cols-2 gap-1">
          <button class="border border-gray-300 px-1 py-1" @click="createAtRoot('create-folder')">新建笔记本</button>
          <button class="border border-gray-300 px-1 py-1" @click="createAtRoot('create-note')">新建笔记</button>
          <button class="border border-gray-300 px-1 py-1" @click="workspace.openDailyNote()">今日日记</button>
          <button class="border border-gray-300 px-1 py-1" :disabled="workspace.maintenanceBusy" @click="workspace.carryYesterday()">转入昨日未完成</button>
          <button class="border border-gray-300 px-1 py-1" :aria-expanded="showTrash" @click="toggleTrash()">回收站</button>
          <button class="border border-gray-300 px-1 py-1" @click="workspace.importMarkdown()">导入 Markdown</button>
        </div>
        <input v-model="search" class="w-full border border-gray-300 px-2 py-1"
          type="search" placeholder="检索笔记…" aria-label="检索笔记" @input="workspace.search(search)" />
      </div>

      <section v-if="selection" class="border-b border-gray-300 bg-gray-50 p-2 space-y-2 text-xs">
        <div class="font-medium break-all">{{ selection.title }}</div>
        <div v-if="mode === 'menu'" class="flex flex-wrap gap-2">
          <template v-if="selection.kind === 'folder' && selection.path.startsWith('notebooks')">
            <button @click="start('create-note')">新建笔记</button>
            <button @click="workspace.importMarkdown(relative)">导入 Markdown</button>
            <button @click="workspace.transferMarkdown(relative, false)">批量导入</button>
            <button @click="workspace.transferMarkdown(relative, true)">导出目录及附件</button>
            <button v-if="!relative.includes('/')" @click="start('create-folder')">
              {{ relative ? '新建子目录' : '新建笔记本' }}
            </button>
          </template>
          <template v-if="selection.kind === 'doc' || (relative && selection.path.startsWith('notebooks/'))">
            <template v-if="selection.kind === 'doc'">
              <button :disabled="organizer.busy" @click="organizer.togglePin(selection.id)">{{ organizer.data.pinned.includes(selection.id) ? '取消置顶' : '置顶' }}</button>
              <button :disabled="organizer.busy" @click="organizer.toggleFavorite(selection.id)">{{ organizer.favorite(selection.id) ? '取消收藏' : '收藏' }}</button>
            </template>
            <button @click="start('rename')">重命名</button>
            <button v-if="selection.path.startsWith('notebooks/')" @click="start('move')">移动</button>
            <button @click="start('delete')">移入回收站</button>
          </template>
          <button @click="selection = undefined">关闭</button>
        </div>
        <form v-else class="space-y-2" @submit.prevent="confirm">
          <input v-if="mode === 'create-folder' || mode === 'create-note' || mode === 'rename'"
            v-model="name" class="w-full border border-gray-300 px-2 py-1" aria-label="名称" placeholder="输入名称" required />
          <select v-if="mode === 'move'" v-model="parent" class="w-full border border-gray-300 px-2 py-1" aria-label="目标目录">
            <option v-for="option in folderOptions" :key="option.path" :value="option.path">{{ option.label }}</option>
          </select>
          <p v-if="mode === 'delete'">
            移入回收站？
            <span v-if="selection.kind === 'folder'">此操作会移动整个目录及其中 {{ expectedCount }} 篇笔记。</span>
          </p>
          <p v-if="error" role="alert" class="text-red-700">{{ error }}</p>
          <div class="flex justify-end gap-2">
            <button type="button" :disabled="busy" class="border border-gray-300 px-2 py-1" @click="selection = undefined">取消</button>
            <button type="submit" :disabled="busy" class="border border-gray-500 px-2 py-1">确认</button>
          </div>
        </form>
      </section>

      <section v-if="showTrash" class="border-b border-gray-300 p-2 text-xs max-h-52 overflow-auto">
        <p v-if="!workspace.trash.length" class="text-gray-500">回收站为空</p>
        <div v-for="item in workspace.trash" :key="item.key" class="flex items-center gap-2 py-1">
          <div class="flex-1 min-w-0">
            <div class="truncate">{{ item.title }}</div>
            <div class="truncate text-gray-500" :title="item.originalPath">{{ item.originalPath }}</div>
          </div>
          <button class="border border-gray-300 px-1" @click="workspace.restore(item.key)">恢复</button>
        </div>
      </section>

      <div class="flex-1 overflow-y-auto p-1.5">
        <template v-if="search.trim()">
          <p class="px-2 text-xs text-gray-500">{{ workspace.searching ? '搜索中…' : '检索结果 ' + workspace.searchResults.length }}</p>
          <button v-for="doc in workspace.searchResults" :key="doc.id"
            class="w-full text-left border-b border-gray-200 px-2 py-1 text-xs"
            @click="editor.openDocument(doc.id)">
            <div class="truncate">{{ doc.title }}</div>
            <div class="truncate text-gray-500">{{ doc.relPath }}</div>
          </button>
        </template>
        <DocumentTreeNode v-else-if="workspace.tree" :node="workspace.tree" :active-doc-id="editor.activeDoc?.id ?? null"
          @open="editor.openDocument($event)" @actions="select" />
      </div>
    </aside>
    <NoteEditorPane />
    <RightInfoSidebar v-show="workspace.rightSidebarOpen" id="note-information-panel" />
  </div>
</template>
