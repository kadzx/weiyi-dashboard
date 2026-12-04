import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { TableMap, findCell, isInTable, selectionCell } from '@tiptap/pm/tables'
import type { Alignment } from '../markdownTable'
import Table from '@tiptap/extension-table'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import TableRow from '@tiptap/extension-table-row'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableColumnAlignment: {
      alignTableColumn: (alignment: Alignment) => ReturnType
    }
  }
}

const ColumnAlignment = Extension.create({
  name: 'tableColumnAlignment',
  addCommands() {
    return {
      alignTableColumn: textAlign => ({ state, tr, dispatch }) => {
        if (!isInTable(state)) return false
        const cell = selectionCell(state)
        const table = cell.node(-1)
        const start = cell.start(-1)
        const column = findCell(cell).left
        const offset = TableMap.get(table).map[column]
        const header = table.nodeAt(offset)
        if (!header) return false
        if (dispatch) tr.setNodeMarkup(start + offset, undefined, { ...header.attrs, textAlign })
        return true
      }
    }
  },
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(transactions, _old, state) {
        if (!transactions.some(transaction => transaction.docChanged)) return null
        const tr = state.tr
        state.doc.descendants((table, position) => {
          if (table.type.name !== 'table') return true
          const map = TableMap.get(table)
          map.map.forEach((offset, index) => {
            const row = Math.floor(index / map.width)
            const cell = table.nodeAt(offset)
            const header = table.nodeAt(map.map[index % map.width])
            if (!cell || !header) return
            const type = state.schema.nodes[row === 0 ? 'tableHeader' : 'tableCell']
            if (cell.type !== type || cell.attrs.textAlign !== header.attrs.textAlign) {
              tr.setNodeMarkup(position + 1 + offset, type, { ...cell.attrs, textAlign: header.attrs.textAlign })
            }
          })
          return false
        })
        return tr.docChanged ? tr : null
      }
    })]
  },
  addGlobalAttributes() {
    return [{
      types: ['tableCell', 'tableHeader'],
      attributes: {
        textAlign: {
          default: null,
          parseHTML: element => element.style.textAlign || null,
          renderHTML: attrs => ['left', 'center', 'right'].includes(attrs.textAlign)
            ? { style: 'text-align: ' + attrs.textAlign }
            : {}
        }
      }
    }]
  }
})

export const markdownTableExtensions = [
  Table.configure({ resizable: false, renderWrapper: true }),
  TableRow,
  TableHeader.extend({ content: 'paragraph' }),
  TableCell.extend({ content: 'paragraph' }),
  ColumnAlignment
]
