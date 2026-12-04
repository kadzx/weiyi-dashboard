import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { common, createLowlight } from 'lowlight'
import { Slice, Fragment } from '@tiptap/pm/model'
import { history } from '@tiptap/pm/history'
import { buildTable, readClipboardTable, validTableSize } from './markdownTable'
import { markdownTableExtensions } from './extensions/MarkdownTable'
import { markdownMathExtensions, type MathInput } from './extensions/MarkdownMath'
import Link from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import TaskList from '@tiptap/extension-task-list'
import StarterKit from '@tiptap/starter-kit'
import { useEditor } from '@tiptap/vue-3'
import { onBeforeUnmount, shallowRef, watch } from 'vue'
import { generateEntityId, isVideoAsset } from '../../../shared/utils/milestone'
import { assetApi } from '../api/asset.api'
import { useEditorStore } from '../stores/editor.store'
import { slashCommands } from './extensions/SlashCommands'
import { useOrganizerStore } from '../stores/organizer.store'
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
import { extractOutline, parseInline, markdownToTipTap, tipTapToMarkdown } from './markdownCodec'
import { docApi } from '../api/doc.api'
import { findReferenceDocuments } from './referenceSearch'

const lowlight = createLowlight(common)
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
  const organizer = useOrganizerStore()
  const mathInput = shallowRef<MathInput>()
  let mathVersion = -1
  const tableAnchor = shallowRef<{ left: number; top: number; bottom: number }>()
  let tableVersion = -1

  let applyingRemoteContent = false
  let loadedNoteId: string | undefined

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
        codeBlock: false,
        heading: { levels: [1, 2, 3, 4, 5, 6] }
      }),
      CodeBlockLowlight.configure({ lowlight }),
      ...markdownTableExtensions,
      ...markdownMathExtensions(openMathInput),
      ...(readOnly ? [] : [slashCommands({
        state: suggestionState,
        openMath,
        openTable,
        openMedia: () => void insertMediaFromFileDialog(),
        collections: () => organizer.data.collections
      })]),
      TaskList,
      ExtendedTaskItem.configure({ nested: true }),
      BlockIdExtension,
      Link.configure({ openOnClick: false }),
      Placeholder.configure({
        placeholder: readOnly ? '' : '输入正文，或按 / 插入内容'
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
      handlePaste: (view, event) => {
        if (readOnly) return true
        const files = Array.from(event.clipboardData?.files ?? []).filter(
          f => f.type.startsWith('image/') || f.type.startsWith('video/')
        )
        if (files.length > 0) {
          event.preventDefault()
          void importMediaFiles(files)
          return true
        }
        const text = event.clipboardData?.getData('text/plain')
        if (!text || view.state.selection.$from.parent.type.spec.code) return false
        const table = readClipboardTable(text, parseInline)
        if (!table) return false
        const node = view.state.schema.nodeFromJSON(table)
        const tableSlice = new Slice(Fragment.from(node), 0, 0)
        if (editor.value?.isActive('table')) {
          // Let the table plugin paste cells into the current selection.
          return view.someProp('handlePaste', handle => handle !== editor.value?.options.editorProps.handlePaste &&
            handle(view, event, tableSlice))
        }
        view.dispatch(view.state.tr.replaceSelection(tableSlice).scrollIntoView())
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

  watch([editor, () => editorStore.editorVersion], ([instance]) => {
    if (!instance) return
    const { view } = instance
    const parsed = markdownToTipTap(editorStore.bodyMarkdown)
    const document = view.state.schema.nodeFromJSON(parsed)
    const id = editorStore.activeDoc?.id
    if (id === loadedNoteId && view.state.doc.eq(document)) {
      editorStore.setOutline(extractOutline(parsed))
      return
    }

    // A loaded document becomes the new undo baseline. Clearing the plugin
    // state keeps undo and redo from crossing a note switch or reload.
    applyingRemoteContent = true
    try {
      instance.unregisterPlugin('history')
      instance.registerPlugin(history())
      instance.chain().setMeta('addToHistory', false).setContent(parsed, false).run()
      loadedNoteId = id
      suggestionState.close()
      editorStore.setOutline(extractOutline(parsed))
    } finally {
      applyingRemoteContent = false
    }
  }, { immediate: true })

  function openTable() {
    const instance = editor.value
    if (!instance) return
    tableVersion = editorStore.editorVersion
    tableAnchor.value = instance.view.coordsAtPos(instance.state.selection.from)
  }

  function closeTable() {
    tableAnchor.value = undefined
    if (tableVersion === editorStore.editorVersion) editor.value?.commands.focus()
  }

  function insertTable(rows: number, cols: number) {
    const instance = editor.value
    if (!instance || tableVersion !== editorStore.editorVersion || !validTableSize(rows, cols)) return
    const { $from } = instance.state.selection
    // GFM tables need a top-level block, including when the command starts inside a list or quote.
    if ($from.depth > 1) {
      const position = $from.after(1)
      const table = buildTable(Array.from({ length: rows }, () => Array<string>(cols).fill('')), [], () => [])
      instance.chain().focus().insertContentAt(position, table).setTextSelection(position + 4).run()
    } else instance.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run()
    closeTable()
  }

  function openMathInput(input: MathInput) {
    mathVersion = editorStore.editorVersion
    mathInput.value = input
  }

  function openMath(inline: boolean) {
    const selection = editor.value?.state.selection
    if (selection) openMathInput({
      from: selection.from, to: selection.to, inline, formula: '', editing: false
    })
  }

  function closeMath() {
    mathInput.value = undefined
    if (mathVersion === editorStore.editorVersion) editor.value?.commands.focus()
  }

  function saveMath(formula: string) {
    const request = mathInput.value
    const instance = editor.value
    if (!instance || !request || mathVersion !== editorStore.editorVersion) return closeMath()
    const type = request.inline ? 'mathInline' : 'mathBlock'
    if (instance.chain().focus().insertContentAt({ from: request.from, to: request.to }, {
      type, attrs: { formula }
    }).run()) closeMath()
  }

  watch(() => editorStore.editorVersion, () => {
    mathInput.value = undefined
    tableAnchor.value = undefined
  })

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

  watch([editor, () => editorStore.restoring, () => editorStore.loading, () => editorStore.windowClosing],
    ([instance, restoring, loading, closing]) => { instance?.setEditable(!readOnly && !restoring && !loading && !closing, false) })

  onBeforeUnmount(() => {
    editor.value?.destroy()
  })

  return {
    editor,
    suggestionState,
    mathInput,
    closeMath,
    saveMath,
    tableAnchor,
    insertTable,
    closeTable,
    insertMediaFromFileDialog,
    assignBlockIdToCurrentBlock
  }
}
