import { Node, nodeInputRule } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import katex from 'katex'
import 'katex/dist/katex.min.css'

export interface MathInput {
  from: number
  to: number
  inline: boolean
  formula: string
  editing: boolean
}

function mathNode(inline: boolean, open: (input: MathInput) => void) {
  const tag = inline ? 'span' : 'div'
  return Node.create({
    name: inline ? 'mathInline' : 'mathBlock',
    group: inline ? 'inline' : 'block',
    inline,
    atom: true,
    selectable: true,
    addAttributes() {
      return { formula: { default: '', rendered: false } }
    },
    parseHTML() {
      return [{ tag: tag + '[data-formula]', getAttrs: element => ({ formula: element.getAttribute('data-formula') }) }]
    },
    renderHTML({ node }) {
      return [tag, { 'data-formula': node.attrs.formula }, node.attrs.formula]
    },
    addInputRules() {
      return [nodeInputRule({
        find: inline ? /(?<![\\$])\$(?!\s|\$)((?:\\.|[^\\$\n])+?)\$$/ : /^\$\$\s*(.+?)\s*\$\$$/,
        type: this.type,
        getAttributes: match => ({ formula: match[1] })
      })]
    },
    addKeyboardShortcuts() {
      return {
        Enter: () => {
          const { selection } = this.editor.state
          if (!this.editor.isEditable || !(selection instanceof NodeSelection) || selection.node.type !== this.type) return false
          open({ from: selection.from, to: selection.to, inline, formula: selection.node.attrs.formula, editing: true })
          return true
        }
      }
    },
    addNodeView() {
      return ({ node, editor, getPos }) => {
        const dom = document.createElement(tag)
        dom.className = inline ? 'markdown-math-inline' : 'markdown-math-block'
        dom.contentEditable = 'false'
        dom.title = node.attrs.formula
        katex.render(node.attrs.formula, dom, { displayMode: !inline, throwOnError: false, trust: false })
        dom.addEventListener('dblclick', event => {
          if (!editor.isEditable) return
          const from = getPos()
          if (from === undefined) return
          event.preventDefault()
          open({ from, to: from + node.nodeSize, inline, formula: node.attrs.formula, editing: true })
        })
        return { dom }
      }
    }
  })
}

export const markdownMathExtensions = (open: (input: MathInput) => void) => [mathNode(true, open), mathNode(false, open)]
