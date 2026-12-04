<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import type { ChainedCommands, Editor } from '@tiptap/core'
import { CellSelection, TableMap, findCell, isInTable, selectionCell } from '@tiptap/pm/tables'

const props = defineProps<{ editor: Editor }>()
type Axis = 'row' | 'column'
type Point = { left: number; top: number }
type Controls = { row: Point; column: Point; addRow?: Point; addColumn?: Point }
const points = shallowRef<Controls>()
const menu = ref<Axis>()
const layer = ref<HTMLElement>()
const menuElement = ref<HTMLElement>()
let animation: number | undefined
let observer: ResizeObserver | undefined

function context() {
  const { state, isEditable } = props.editor
  if (!isEditable || !isInTable(state)) return
  const cell = selectionCell(state)
  const table = cell.node(-1)
  return { cell, map: TableMap.get(table), index: findCell(cell) }
}

function measure() {
  animation = undefined
  const current = context()
  if (!current) { points.value = undefined; menu.value = undefined; return }
  const { view } = props.editor
  const cell = view.nodeDOM(current.cell.pos)
  const table = cell instanceof HTMLElement ? cell.closest('table') : null
  const viewport = view.dom.closest('.note-canvas')
  const wrapper = table?.closest('.tableWrapper')
  if (!(cell instanceof HTMLElement) || !table || !viewport) { points.value = undefined; return }
  const bounds = viewport.getBoundingClientRect()
  const tableBounds = table.getBoundingClientRect()
  const cellBounds = cell.getBoundingClientRect()
  const left = Math.max(bounds.left, wrapper?.getBoundingClientRect().left ?? bounds.left)
  const right = Math.min(bounds.right, wrapper?.getBoundingClientRect().right ?? bounds.right)
  if (cellBounds.bottom <= bounds.top || cellBounds.top >= bounds.bottom || cellBounds.right <= left || cellBounds.left >= right) {
    points.value = undefined
    menu.value = undefined
    return
  }
  const x = Math.max(left + 11, Math.min(right - 11, (cellBounds.left + cellBounds.right) / 2))
  const y = Math.max(bounds.top + 11, Math.min(bounds.bottom - 11, (cellBounds.top + cellBounds.bottom) / 2))
  points.value = {
    row: { left: Math.max(bounds.left + 11, left - 14), top: y },
    column: { left: x, top: Math.max(bounds.top + 11, tableBounds.top - 14) },
    addColumn: tableBounds.right <= right + 1 ? { left: Math.min(bounds.right - 11, tableBounds.right + 14), top: y } : undefined,
    addRow: tableBounds.bottom < bounds.bottom - 11 ? { left: x, top: tableBounds.bottom + 14 } : undefined
  }
}

function scheduleMeasure() {
  if (animation === undefined) animation = requestAnimationFrame(measure)
}

function onSelection() {
  menu.value = undefined
  scheduleMeasure()
}

function outside(event: PointerEvent) {
  if (!layer.value?.contains(event.target as Node)) menu.value = undefined
}

onMounted(() => {
  props.editor.on('transaction', scheduleMeasure)
  props.editor.on('selectionUpdate', onSelection)
  document.addEventListener('scroll', scheduleMeasure, true)
  document.addEventListener('pointerdown', outside, true)
  window.addEventListener('resize', scheduleMeasure)
  observer = new ResizeObserver(scheduleMeasure)
  observer.observe(props.editor.view.dom)
  const viewport = props.editor.view.dom.closest('.note-canvas')
  if (viewport) observer.observe(viewport)
  scheduleMeasure()
})

onBeforeUnmount(() => {
  props.editor.off('transaction', scheduleMeasure)
  props.editor.off('selectionUpdate', onSelection)
  document.removeEventListener('scroll', scheduleMeasure, true)
  document.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('resize', scheduleMeasure)
  observer?.disconnect()
  if (animation !== undefined) cancelAnimationFrame(animation)
})

function position(point: Point) {
  return { left: point.left + 'px', top: point.top + 'px' }
}

function menuPosition(point: Point) {
  return position({
    left: Math.max(10, Math.min(window.innerWidth - 182, point.left + 12)),
    top: Math.max(10, Math.min(window.innerHeight - (menu.value === 'column' ? 270 : 190), point.top + 12))
  })
}

async function toggle(axis: Axis) {
  menu.value = menu.value === axis ? undefined : axis
  if (!menu.value) return
  await nextTick()
  menuElement.value?.querySelector('button')?.focus()
}

function closeMenu() {
  menu.value = undefined
  if (!props.editor.isDestroyed) props.editor.commands.focus()
}

function run(command: (chain: ChainedCommands) => ChainedCommands) {
  menu.value = undefined
  command(props.editor.chain().focus()).run()
}

function select(axis: Axis) {
  const current = context()
  if (!current) return
  const selection = axis === 'row' ? CellSelection.rowSelection(current.cell) : CellSelection.colSelection(current.cell)
  menu.value = undefined
  props.editor.view.dispatch(props.editor.state.tr.setSelection(selection))
  props.editor.view.focus()
}

function append(axis: Axis) {
  const current = context()
  if (!current) return
  const { cell, map, index } = current
  const offset = axis === 'row' ? (map.height - 1) * map.width + index.left : index.top * map.width + map.width - 1
  const position = cell.start(-1) + map.map[offset] + 2
  run(chain => {
    const atEdge = chain.setTextSelection(position)
    return axis === 'row' ? atEdge.addRowAfter() : atEdge.addColumnAfter()
  })
}
</script>

<template>
  <Teleport to="body">
    <div v-if="points" ref="layer" @keydown.esc.prevent.stop="closeMenu">
      <button type="button" class="table-edge-control" :style="position(points.row)" aria-label="行操作"
        :aria-expanded="menu === 'row'" title="行操作" @mousedown.prevent @click="toggle('row')">⋮</button>
      <button type="button" class="table-edge-control table-column-handle" :style="position(points.column)" aria-label="列操作"
        :aria-expanded="menu === 'column'" title="列操作" @mousedown.prevent @click="toggle('column')">⋯</button>
      <button v-if="points.addRow" type="button" class="table-edge-control table-edge-add" :style="position(points.addRow)"
        aria-label="表格底部加行" title="表格底部加行" @mousedown.prevent @click="append('row')">+</button>
      <button v-if="points.addColumn" type="button" class="table-edge-control table-edge-add" :style="position(points.addColumn)"
        aria-label="表格右侧加列" title="表格右侧加列" @mousedown.prevent @click="append('column')">+</button>
      <div v-if="menu" ref="menuElement" class="table-edge-menu" :style="menuPosition(points[menu])" :aria-label="menu === 'row' ? '行操作菜单' : '列操作菜单'">
        <template v-if="menu === 'row'">
          <button type="button" @click="run(c => c.addRowBefore())">上方加行</button>
          <button type="button" @click="run(c => c.addRowAfter())">下方加行</button>
          <button type="button" @click="select('row')">选择整行</button>
          <button type="button" :disabled="!editor.can().deleteRow()" @click="run(c => c.deleteRow())">删行</button>
        </template>
        <template v-else>
          <button type="button" @click="run(c => c.addColumnBefore())">左侧加列</button>
          <button type="button" @click="run(c => c.addColumnAfter())">右侧加列</button>
          <button type="button" @click="select('column')">选择整列</button>
          <div class="table-edge-align" role="group" aria-label="表格列对齐">
            <button type="button" @click="run(c => c.alignTableColumn('left'))">居左</button>
            <button type="button" @click="run(c => c.alignTableColumn('center'))">居中</button>
            <button type="button" @click="run(c => c.alignTableColumn('right'))">居右</button>
          </div>
          <button type="button" :disabled="!editor.can().deleteColumn()" @click="run(c => c.deleteColumn())">删列</button>
        </template>
        <button type="button" class="table-edge-delete" @click="run(c => c.deleteTable())">删除表格</button>
      </div>
    </div>
  </Teleport>
</template>
