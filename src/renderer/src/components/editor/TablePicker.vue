<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { tableSizeLimits, validTableSize } from '../../editor/markdownTable'

const props = defineProps<{ anchor: { left: number; top: number; bottom: number } }>()
const emit = defineEmits<{ insert: [rows: number, cols: number]; close: [] }>()
const gridSize = 8
const rows = ref<number | string>(3)
const cols = ref<number | string>(3)
const gridRow = ref(3)
const gridCol = ref(3)
const popup = ref<HTMLDialogElement>()
const grid = ref<HTMLElement>()
const valid = computed(() => validTableSize(Number(rows.value), Number(cols.value)))
const position = computed(() => {
  const left = Math.min(props.anchor.left, window.innerWidth - 316)
  const top = props.anchor.bottom + 330 <= window.innerHeight ? props.anchor.bottom + 7 : props.anchor.top - 323
  return { left: Math.max(12, left) + 'px', top: Math.max(12, top) + 'px' }
})

onMounted(() => {
  popup.value?.showModal()
  focusGrid()
})

function preview(row: number, col: number) {
  rows.value = row
  cols.value = col
  gridRow.value = row
  gridCol.value = col
}

function focusGrid() {
  grid.value?.querySelector<HTMLButtonElement>('[data-row="' + gridRow.value + '"][data-col="' + gridCol.value + '"]')?.focus()
}

function navigate(event: KeyboardEvent) {
  const deltas: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
  const delta = deltas[event.key]
  if (!delta) return
  event.preventDefault()
  const clamp = (value: number) => Math.min(gridSize, Math.max(1, value))
  preview(clamp(gridRow.value + delta[0]), clamp(gridCol.value + delta[1]))
  void nextTick(focusGrid)
}

function submit() {
  if (valid.value) emit('insert', Number(rows.value), Number(cols.value))
}
</script>

<template>
  <dialog ref="popup" class="table-picker" :style="position" aria-labelledby="table-picker-title"
    @cancel.prevent="emit('close')" @click.self="emit('close')">
    <form @submit.prevent="submit">
      <header>
        <h2 id="table-picker-title">插入表格</h2>
        <button type="button" aria-label="关闭表格选择器" @click="emit('close')">×</button>
      </header>
      <div ref="grid" class="table-picker-grid" role="group" aria-label="表格尺寸网格" @keydown="navigate">
        <template v-for="row in gridSize" :key="row">
          <button v-for="col in gridSize" :key="col" type="button" :data-row="row" :data-col="col"
            :tabindex="gridRow === row && gridCol === col ? 0 : -1"
            :aria-label="row + ' 行 × ' + col + ' 列'" :class="{ 'is-highlighted': row <= Number(rows) && col <= Number(cols) }"
            @pointerenter="preview(row, col)" @click="emit('insert', row, col)" />
        </template>
      </div>
      <footer>
        <label>行 <input v-model.number="rows" type="number" min="1" :max="tableSizeLimits.rows" step="1" required aria-label="表格行数" /></label>
        <span aria-hidden="true">×</span>
        <label>列 <input v-model.number="cols" type="number" min="1" :max="tableSizeLimits.cols" step="1" required aria-label="表格列数" /></label>
        <button type="submit" :disabled="!valid">插入</button>
      </footer>
    </form>
  </dialog>
</template>
