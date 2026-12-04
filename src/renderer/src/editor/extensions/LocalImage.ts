import { mergeAttributes, Node } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import LocalImageView from '../../components/editor/LocalImageView.vue'

export const LocalImage = Node.create({
  name: 'localImage',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: '' },
      alt: { default: '' }
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-local-image]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-local-image': '' })]
  },

  addNodeView() {
    return VueNodeViewRenderer(LocalImageView)
  }
})
