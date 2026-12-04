import { mergeAttributes, Node } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion from '@tiptap/suggestion'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import BlockRefView from '../../components/editor/BlockRefView.vue'
import {
  allowNoteSuggestion,
  createSuggestionRenderer,
  type SuggestionOption,
  type SuggestionPopupState
} from './SuggestionBridge'

export interface BlockRefOptions {
  suggestionState: SuggestionPopupState
  queryBlocks: (query: string) => Promise<SuggestionOption[]>
  resolve: (option: SuggestionOption) => Promise<string | undefined>
}

export const BlockRef = Node.create<BlockRefOptions>({
  name: 'blockRef',
  group: 'inline',
  inline: true,
  atom: true,

  addOptions() {
    return {
      suggestionState: null as unknown as SuggestionPopupState,
      queryBlocks: async () => [],
      resolve: async option => option.payload
    }
  },

  addAttributes() {
    return {
      blockId: {
        default: ''
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-block-ref]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-block-ref': '' }), `((${HTMLAttributes.blockId}))`]
  },

  addNodeView() {
    return VueNodeViewRenderer(BlockRefView)
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<SuggestionOption>({
        editor: this.editor,
        pluginKey: new PluginKey('blockRefSuggestion'),
        char: '((',
        allowedPrefixes: null,
        allow: allowNoteSuggestion,
        allowSpaces: true,
        items: async ({ query }) => this.options.queryBlocks(query),
        command: ({ editor, range, props }) => {
          const original = editor.state.doc
          void this.options.resolve(props).then(id => {
            if (!id || editor.isDestroyed || editor.state.doc !== original) return
            editor.chain().focus().insertContentAt(range, [
              { type: this.name, attrs: { blockId: id } }, { type: 'text', text: ' ' }
            ]).run()
          })
        },
        render: createSuggestionRenderer(this.options.suggestionState, 'block')
      })
    ]
  }
})
