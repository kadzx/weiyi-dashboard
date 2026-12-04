import { mergeAttributes, Node } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import CollectionBlockView from '../../components/editor/CollectionBlockView.vue'

export const CollectionBlock = Node.create({
  name: 'collectionBlock',
  group: 'block',
  atom: true,
  addAttributes() { return { collectionId: { default: '' } } },
  parseHTML() { return [{ tag: 'section[data-collection-block]' }] },
  renderHTML({ HTMLAttributes }) {
    return ['section', mergeAttributes(HTMLAttributes, { 'data-collection-block': '' }), '智能清单']
  },
  addNodeView() { return VueNodeViewRenderer(CollectionBlockView) }
})
