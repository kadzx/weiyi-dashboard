import Link from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import TaskList from '@tiptap/extension-task-list'
import StarterKit from '@tiptap/starter-kit'
import { useEditor } from '@tiptap/vue-3'
import { onBeforeUnmount, watch } from 'vue'
import { generateEntityId, isVideoAsset } from '../../../shared/utils/milestone'
import { assetApi } from '../api/asset.api'
import { useEditorStore } from '../stores/editor.store'
import { useMilestoneStore } from '../stores/milestone.store'
import { useWorkspaceStore } from '../stores/workspace.store'
import { BlockIdExtension, ExtendedTaskItem } from './extensions/BlockMeta'
import { BlockRef } from './extensions/BlockRef'
import { CollectionBlock } from './extensions/CollectionBlock'
import { LocalImage } from './extensions/LocalImage'
import { LocalVideo } from './extensions/LocalVideo'
import { MilestoneBadge } from './extensions/MilestoneBadge'
import { createSuggestionState, type SuggestionOption } from './extensions/SuggestionBridge'
import { WikiLink } from './extensions/WikiLink'
import { extractOutline, markdownToTipTap, tipTapToMarkdown } from './markdownCodec'
import { docApi } from '../api/doc.api'
import { findReferenceDocuments } from './referenceSearch'

const MAX_BUFFER_BYTES = 30 * 1024 * 1024

function extFromMime(mime: string): string {
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'image/bmp': 'bmp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov'
  }
  return map[mime.toLowerCase()] ?? 'png'
}

export function useNoteEditor(readOnly = false) {
  const editorStore = useEditorStore()
  const workspaceStore = useWorkspaceStore()
  const milestoneStore = useMilestoneStore()
  const suggestionState = createSuggestionState()

  let applyingRemoteContent = false

  function insertAssetNode(relPath: string, title = '') {
    const instance = editor.value
    if (!instance) return
    if (isVideoAsset(relPath)) {
      instance.chain().focus().insertContent({ type: 'localVideo', attrs: { src: relPath, title } }).run()
    } else {
      instance.chain().focus().insertContent({ type: 'localImage', attrs: { src: relPath, alt: title } }).run()
    }
  }

  async function importMediaFiles(files: File[]) {
    for (const file of files) {
      if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) continue
      if (file.size > MAX_BUFFER_BYTES) {
        editorStore.setError('文件超过 30MB，请点击工具栏 [插入图片/视频] 从本地流式导入')
        continue
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const name =
          file.name && file.name.includes('.')
            ? file.name
            : `paste.${extFromMime(file.type)}`
        const relPath = await assetApi.importBuffer(name, bytes)
        insertAssetNode(relPath, file.name || '')
      } catch (err) {
        editorStore.setError(err instanceof Error ? err.message : '导入媒体失败')
      }
    }
  }

  const editor = useEditor({
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] }
      }),
      TaskList,
      ExtendedTaskItem.configure({ nested: true }),
      BlockIdExtension,
      Link.configure({ openOnClick: false }),
      Placeholder.configure({
        placeholder: '输入正文，支持 - [ ] 待办、[[双链]]、((块引用))、{{day:正数日}}，可直接粘贴图片/视频…'
      }),
      WikiLink.configure({
        suggestionState,
        queryDocs: query => findReferenceDocuments(workspaceStore.allDocuments, query, editorStore.activeDoc?.id)
      }),
      BlockRef.configure({
        suggestionState,
        queryBlocks: async (query): Promise<SuggestionOption[]> => {
          const blocks = await docApi.blockCandidates(query.trim())
          return blocks.filter(block => block.persisted || block.docId !== editorStore.activeDoc?.id).slice(0, 25).map(block => {
            const docTitle = workspaceStore.docById.get(block.docId)?.title ?? block.docId
            return {
              id: block.id || block.docId + ':' + block.line,
              label: block.content || '(空块)',
              subtitle: `${docTitle} · L${block.line}`,
              payload: block.id,
              candidate: block
            }
          })
        },
        resolve: async option => {
          if (option.payload) return option.payload
          const candidate = option.candidate
          if (!candidate) return
          try {
            const block = await docApi.bindBlock(candidate.docId, candidate.line, candidate.revision)
            return block.id
          } catch (error) { editorStore.setError(error instanceof Error ? error.message : '无法建立块引用') }
        }
      }),
      MilestoneBadge.configure({
        suggestionState,
        queryMilestones: (query): SuggestionOption[] => {
          const q = query.toLowerCase()
          return milestoneStore.milestones
            .filter(m => !q || m.title.toLowerCase().includes(q) || m.id.toLowerCase().includes(q))
            .slice(0, 15)
            .map(m => ({
              id: m.id,
              label: `${m.icon || '📌'} ${m.title}`,
              subtitle: `起始 ${m.startDate} · 第 ${m.days} 天`,
              payload: m.id
            }))
        }
      }),
      LocalImage,
      LocalVideo,
      CollectionBlock
    ],
    editorProps: {
      handlePaste: (_view, event) => {
        if (readOnly) return true
        const files = Array.from(event.clipboardData?.files ?? []).filter(
          f => f.type.startsWith('image/') || f.type.startsWith('video/')
        )
        if (files.length === 0) return false
        event.preventDefault()
        void importMediaFiles(files)
        return true
      },
      handleDrop: (_view, event) => {
        if (readOnly) return true
        const files = Array.from(event.dataTransfer?.files ?? []).filter(
          f => f.type.startsWith('image/') || f.type.startsWith('video/')
        )
        if (files.length === 0) return false
        event.preventDefault()
        void importMediaFiles(files)
        return true
      }
    },
    onUpdate: ({ editor: instance }) => {
      if (applyingRemoteContent) return
      const json = instance.getJSON()
      editorStore.setOutline(extractOutline(json))
      editorStore.updateBodyFromEditor(tipTapToMarkdown(json))
    }
  })

  watch(
    () => editorStore.editorVersion,
    () => {
      const instance = editor.value
      if (!instance) return
      applyingRemoteContent = true
      try {
        const parsed = markdownToTipTap(editorStore.bodyMarkdown)
        instance.commands.setContent(parsed, false)
        editorStore.setOutline(extractOutline(parsed))
      } finally {
        applyingRemoteContent = false
      }
    },
    { immediate: true }
  )

  watch(
    editor,
    instance => {
      if (!instance) return
      applyingRemoteContent = true
      try {
        const parsed = markdownToTipTap(editorStore.bodyMarkdown)
        instance.commands.setContent(parsed, false)
        editorStore.setOutline(extractOutline(parsed))
      } finally {
        applyingRemoteContent = false
      }
    },
    { once: true }
  )

  function insertDocumentReference() {
    if (!readOnly) editor.value?.chain().focus().insertContent('[[').run()
  }

  async function insertMediaFromFileDialog() {
    try {
      const relPath = await assetApi.importFile()
      if (!relPath) return
      insertAssetNode(relPath)
    } catch (err) {
      editorStore.setError(err instanceof Error ? err.message : '导入本地文件失败')
    }
  }

  function assignBlockIdToCurrentBlock(): string | null {
    const instance = editor.value
    if (!instance) return null
    const blockId = generateEntityId()
    const { $from } = instance.state.selection
    for (let depth = $from.depth; depth > 0; depth--) {
      const node = $from.node(depth)
      if (node.type.name === 'taskItem' && typeof node.attrs.blockId === 'string') return node.attrs.blockId
    }
    const parentType = $from.parent.type.name
    if (parentType === 'paragraph' || parentType === 'heading') {
      const existing = $from.parent.attrs.blockId as string | null
      const chosen = existing || blockId
      if (!existing) {
        instance.chain().focus().updateAttributes(parentType, { blockId: chosen }).run()
      }
      return chosen
    }
    return null
  }

  watch([editor, () => editorStore.restoring, () => editorStore.loading], ([instance, restoring, loading]) => {
    instance?.setEditable(!readOnly && !restoring && !loading, false)
  })

  onBeforeUnmount(() => {
    editor.value?.destroy()
  })

  return {
    editor,
    suggestionState,
    insertDocumentReference,
    insertMediaFromFileDialog,
    assignBlockIdToCurrentBlock
  }
}
