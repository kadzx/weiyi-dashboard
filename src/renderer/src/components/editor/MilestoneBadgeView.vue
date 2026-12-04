<script setup lang="ts">
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/vue-3'
import { computed } from 'vue'
import { calcElapsedDays } from '../../../../shared/utils/milestone'
import { useMilestoneStore } from '../../stores/milestone.store'
import { useWorkspaceStore } from '../../stores/workspace.store'

const props = defineProps<NodeViewProps>()
const milestoneStore = useMilestoneStore()
const workspaceStore = useWorkspaceStore()

const milestoneId = computed(() => String(props.node.attrs.milestoneId ?? ''))
const fallbackText = computed(() => '{{day:' + milestoneId.value + '}} (未知纪念日)')
const milestone = computed(() => milestoneStore.getById(milestoneId.value))
const elapsedDays = computed(() => {
  const m = milestone.value
  if (!m) return null
  return calcElapsedDays(m.startDate, m.includeStartDay, milestoneStore.today)
})

async function openMilestone() {
  if (milestone.value) {
    await milestoneStore.selectMilestone(milestone.value.id)
  }
  await workspaceStore.setActiveView('milestones')
}
</script>

<template>
  <NodeViewWrapper as="span" class="inline-block align-baseline">
    <button
      type="button"
      class="inline-flex items-center gap-1 border border-amber-400 bg-amber-50 px-1.5 py-0 text-xs text-amber-900 cursor-pointer"
      @click.prevent="openMilestone"
    >
      <template v-if="milestone && elapsedDays !== null">
        <span>{{ milestone.icon || '📌' }}</span>
        <span>{{ milestone.title }}</span>
        <span>·</span>
        <span>已第 {{ elapsedDays }} 天</span>
      </template>
      <template v-else>
        <span>{{ fallbackText }}</span>
      </template>
    </button>
  </NodeViewWrapper>
</template>
