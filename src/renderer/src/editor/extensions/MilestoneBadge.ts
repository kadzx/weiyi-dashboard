import { mergeAttributes, Node } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion from '@tiptap/suggestion'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import MilestoneBadgeView from '../../components/editor/MilestoneBadgeView.vue'
import {
  allowNoteSuggestion,
  createSuggestionRenderer,
  type SuggestionOption,
  type SuggestionPopupState
} from './SuggestionBridge'

export interface MilestoneBadgeOptions {
  suggestionState: SuggestionPopupState
  queryMilestones: (query: string) => SuggestionOption[]
}

export const MilestoneBadge = Node.create<MilestoneBadgeOptions>({
  name: 'milestoneBadge',
  group: 'inline',
  inline: true,
  atom: true,

  addOptions() {
    return {
      suggestionState: null as unknown as SuggestionPopupState,
      queryMilestones: () => []
    }
  },

  addAttributes() {
    return {
      milestoneId: {
        default: ''
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-milestone-badge]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-milestone-badge': '' }),
      `{{day:${HTMLAttributes.milestoneId}}}`
    ]
  },

  addNodeView() {
    return VueNodeViewRenderer(MilestoneBadgeView)
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<SuggestionOption>({
        editor: this.editor,
        pluginKey: new PluginKey('milestoneBadgeSuggestion'),
        char: '{{',
        allowedPrefixes: null,
        allow: allowNoteSuggestion,
        allowSpaces: false,
        items: ({ query }) => {
          const clean = query.replace(/^day:?/i, '').trim()
          return this.options.queryMilestones(clean)
        },
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              { type: this.name, attrs: { milestoneId: props.payload } },
              { type: 'text', text: ' ' }
            ])
            .run()
        },
        render: createSuggestionRenderer(this.options.suggestionState, 'milestone')
      })
    ]
  }
})
