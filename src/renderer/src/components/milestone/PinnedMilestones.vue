<script setup lang="ts">
import { calcElapsedDays } from '../../../../shared/utils/milestone'
import { useMilestoneStore } from '../../stores/milestone.store'
import { useWorkspaceStore } from '../../stores/workspace.store'

const milestoneStore = useMilestoneStore()
const workspaceStore = useWorkspaceStore()

async function openMilestone(id: string) {
  await milestoneStore.selectMilestone(id)
  await workspaceStore.setActiveView('milestones')
}
</script>

<template>
  <section v-if="milestoneStore.pinnedMilestones.length > 0" class="border-b border-gray-300 p-2 space-y-1.5 bg-gray-50">
    <div class="text-[11px] font-semibold text-gray-600">置顶正数日</div>
    <button
      v-for="item in milestoneStore.pinnedMilestones"
      :key="item.id"
      type="button"
      class="w-full text-left border border-gray-300 bg-white px-2 py-1 text-xs flex items-center justify-between gap-2 cursor-pointer"
      @click="openMilestone(item.id)"
    >
      <span class="truncate">{{ item.icon || '📌' }} {{ item.title }}</span>
      <span class="shrink-0 font-semibold text-gray-800">
        第{{ calcElapsedDays(item.startDate, item.includeStartDay, milestoneStore.today) }}天
      </span>
    </button>
  </section>
</template>
