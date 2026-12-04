import { mergeAttributes, Node } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import LocalVideoView from '../../components/editor/LocalVideoView.vue'

export const LocalVideo = Node.create({
  name: 'localVideo',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: '' },
      title: { default: '' }
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-local-video]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-local-video': '' })]
  },

  addNodeView() {
    return VueNodeViewRenderer(LocalVideoView)
  }
})
