import { Extension, type Editor } from '@tiptap/core'
import TaskItem from '@tiptap/extension-task-item'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { generateEntityId } from '../../../../shared/utils/milestone'

const blockFocusKey = new PluginKey<string | null>('referenceBlockFocus')

export function decorateBlock(editor: Editor, id: string | null) {
  editor.view.dispatch(editor.state.tr.setMeta(blockFocusKey, id).setMeta('addToHistory', false))
}

const BLOCK_ID_PATTERN = /^\d{14}-[a-z0-9]{7}$/

export const BlockIdExtension = Extension.create({
  name: 'blockIdMeta',
  addProseMirrorPlugins() {
    return [new Plugin<string | null>({
      key: blockFocusKey,
      state: {
        init: () => null,
        apply(transaction, previous) {
          const value: unknown = transaction.getMeta(blockFocusKey)
          return typeof value === 'string' || value === null ? value : previous
        }
      },
      props: {
        decorations(state) {
          const id = blockFocusKey.getState(state)
          if (!id) return DecorationSet.empty
          const decorations: Decoration[] = []
          state.doc.descendants((node, position) => {
            if (node.attrs.blockId === id) {
              decorations.push(Decoration.node(position, position + node.nodeSize, {
                class: 'weiyi-block-focus bg-yellow-100'
              }))
            }
          })
          return DecorationSet.create(state.doc, decorations)
        }
      }
    })]
  },
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'listItem'],
        attributes: {
          blockId: {
            default: null,
            renderHTML: attrs => attrs.blockId ? { 'data-block-id': attrs.blockId } : {}
          }
        }
      }
    ]
  }
})

export const ExtendedTaskItem = TaskItem.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      blockId: {
        default: null,
        renderHTML: attrs => attrs.blockId ? { 'data-block-id': attrs.blockId } : {}
      },
      status: {
        default: 'todo'
      },
      dueDate: {
        default: null
      },
      schedule: {
        default: null
      },
      repeat: { default: null },
      remindBeforeMin: { default: null },
      seriesId: { default: null },
      priority: {
        default: 0
      }
    }
  },

  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: new PluginKey('ensureTaskBlockId'),
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some(tr => tr.docChanged)) return null
          const tr = newState.tr
          const seen = new Set<string>()
          let modified = false

          newState.doc.descendants((node, pos) => {
            if (node.type.name !== 'taskItem') return
            const currentId = typeof node.attrs.blockId === 'string' ? node.attrs.blockId : ''
            const valid = BLOCK_ID_PATTERN.test(currentId)
            if (valid && !seen.has(currentId)) {
              seen.add(currentId)
              return
            }
            const nextId = generateEntityId()
            seen.add(nextId)
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, blockId: nextId })
            modified = true
          })

          if (!modified) return null
          tr.setMeta('addToHistory', false)
          return tr
        }
      })
    ]
  }
})
