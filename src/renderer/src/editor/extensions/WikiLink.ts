import { mergeAttributes, Node } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion from '@tiptap/suggestion'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import WikiLinkView from '../../components/editor/WikiLinkView.vue'
import {
  allowNoteSuggestion,
  createSuggestionRenderer,
  type SuggestionOption,
  type SuggestionPopupState
} from './SuggestionBridge'

export interface WikiLinkOptions {
  suggestionState: SuggestionPopupState
  queryDocs: (query: string) => SuggestionOption[]
}

export const WikiLink = Node.create<WikiLinkOptions>({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,

  addOptions() {
    return {
      suggestionState: null as unknown as SuggestionPopupState,
      queryDocs: () => []
    }
  },

  addAttributes() {
    return {
      target: {
        default: ''
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-wiki-link]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-wiki-link': '' }), `[[${HTMLAttributes.target}]]`]
  },

  addNodeView() {
    return VueNodeViewRenderer(WikiLinkView)
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<SuggestionOption>({
        editor: this.editor,
        pluginKey: new PluginKey('wikiLinkSuggestion'),
        char: '[[',
        allowedPrefixes: null,
        allow: allowNoteSuggestion,
        allowSpaces: true,
        items: ({ query }) => this.options.queryDocs(query),
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              { type: this.name, attrs: { target: props.payload } },
              { type: 'text', text: ' ' }
            ])
            .run()
        },
        render: createSuggestionRenderer(this.options.suggestionState, 'wiki')
      })
    ]
  }
})
