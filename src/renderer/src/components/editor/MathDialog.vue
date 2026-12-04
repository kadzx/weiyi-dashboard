<script setup lang="ts">
import { onMounted, ref, watchPostEffect } from 'vue'
import katex from 'katex'
import type { MathInput } from '../../editor/extensions/MarkdownMath'

const props = defineProps<{ input: MathInput }>()
const emit = defineEmits<{ save: [formula: string]; close: [] }>()
const dialog = ref<HTMLDialogElement>()
const preview = ref<HTMLElement>()
const source = ref(props.input.formula)
const invalid = ref('')
const valid = ref(false)

onMounted(() => dialog.value?.showModal())
watchPostEffect(() => {
  if (!preview.value) return
  const formula = source.value.trim()
  valid.value = false
  invalid.value = ''
  preview.value.replaceChildren()
  if (!formula) return
  if (props.input.inline && /[\r\n]/.test(formula)) {
    invalid.value = '行内公式使用单行 LaTeX，多行公式可插入公式块。'
    return
  }
  try {
    katex.render(formula, preview.value, { displayMode: !props.input.inline, throwOnError: true, trust: false })
    valid.value = true
  } catch (error) {
    invalid.value = error instanceof Error ? error.message : '无法渲染公式'
  }
})

function submit() {
  if (valid.value) emit('save', source.value.trim())
}
</script>

<template>
  <dialog ref="dialog" class="latex-dialog" aria-labelledby="latex-dialog-title" @cancel.prevent="emit('close')">
    <form @submit.prevent="submit">
      <header>
        <h2 id="latex-dialog-title">{{ input.editing ? '编辑' : '插入' }}{{ input.inline ? '行内公式' : '公式块' }}</h2>
        <button type="button" aria-label="关闭公式窗口" @click="emit('close')">×</button>
      </header>
      <label class="grid gap-2 text-sm">
        LaTeX 源码
        <textarea v-model="source" autofocus spellcheck="false" rows="4" placeholder="\frac{a}{b}"
          @keydown.ctrl.enter.prevent="submit" />
      </label>
      <div class="latex-preview" aria-label="公式预览">
        <div ref="preview" />
        <p v-if="!source.trim()" class="text-slate-500">输入 LaTeX 后预览公式</p>
        <p v-if="invalid" role="alert" class="text-red-700">{{ invalid }}</p>
      </div>
      <footer>
        <button type="button" @click="emit('close')">取消</button>
        <button type="submit" :disabled="!valid">{{ input.editing ? '更新公式' : '插入公式' }}</button>
      </footer>
    </form>
  </dialog>
</template>
