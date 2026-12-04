import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { DocumentInfo, Input, MilestoneSummary } from '../../../shared/ipc-channels'
import { localDate } from '../../../shared/utils/dates'
import { milestoneApi } from '../api/milestone.api'

export type MilestoneDisplayMode = 'days' | 'ymd'

export const useMilestoneStore = defineStore('milestone', () => {
  const milestones = ref<MilestoneSummary[]>([])
  const selectedId = ref<string | null>(null)
  const timelineDocs = ref<DocumentInfo[]>([])
  const timelineLoading = ref(false)
  const displayMode = ref<MilestoneDisplayMode>('days')
  const today = ref(localDate())
  const loading = ref(false)
  const error = ref<string | null>(null)

  const byId = computed<Map<string, MilestoneSummary>>(() => {
    const map = new Map<string, MilestoneSummary>()
    for (const item of milestones.value) map.set(item.id, item)
    return map
  })

  const pinnedMilestones = computed(() =>
    milestones.value.filter(item => item.isPinned)
  )

  const selectedMilestone = computed<MilestoneSummary | null>(() =>
    selectedId.value ? (byId.value.get(selectedId.value) ?? null) : null
  )

  function getById(id: string): MilestoneSummary | undefined {
    return byId.value.get(id)
  }

  function toggleDisplayMode() {
    displayMode.value = displayMode.value === 'days' ? 'ymd' : 'days'
  }

  function refreshToday() {
    const current = localDate()
    if (today.value !== current) {
      today.value = current
      void loadMilestones()
    }
  }

  async function selectMilestone(id: string | null) {
    selectedId.value = id
    if (!id) {
      timelineDocs.value = []
      return
    }
    timelineLoading.value = true
    try {
      timelineDocs.value = await milestoneApi.timeline(id)
    } catch (err) {
      error.value = err instanceof Error ? err.message : '加载时间轴失败'
      timelineDocs.value = []
    } finally {
      timelineLoading.value = false
    }
  }

  async function loadMilestones() {
    loading.value = true
    error.value = null
    try {
      milestones.value = await milestoneApi.list()
      if (selectedId.value && byId.value.has(selectedId.value)) {
        await selectMilestone(selectedId.value)
      } else if (milestones.value.length > 0 && !selectedId.value) {
        await selectMilestone(milestones.value[0].id)
      } else if (milestones.value.length === 0) {
        selectedId.value = null
        timelineDocs.value = []
      }
    } catch (err) {
      error.value = err instanceof Error ? err.message : '加载正数日失败'
    } finally {
      loading.value = false
    }
  }

  async function upsertMilestone(input: Input<'milestone:upsert'>) {
    error.value = null
    const saved = await milestoneApi.upsert(input)
    await loadMilestones()
    await selectMilestone(saved.id)
    return saved
  }

  async function deleteMilestone(id: string) {
    error.value = null
    await milestoneApi.remove(id)
    if (selectedId.value === id) {
      selectedId.value = null
      timelineDocs.value = []
    }
    await loadMilestones()
  }

  async function togglePin(id: string) {
    const existing = getById(id)
    if (!existing) return
    await upsertMilestone({
      id: existing.id,
      title: existing.title,
      startDate: existing.startDate,
      includeStartDay: existing.includeStartDay,
      icon: existing.icon,
      isPinned: !existing.isPinned,
      linkedTag: existing.linkedTag,
      linkedDocId: existing.linkedDocId,
      remindMilestones: existing.remindMilestones
    })
  }

  return {
    milestones,
    selectedId,
    timelineDocs,
    timelineLoading,
    displayMode,
    today,
    loading,
    error,
    byId,
    pinnedMilestones,
    selectedMilestone,
    getById,
    toggleDisplayMode,
    refreshToday,
    selectMilestone,
    loadMilestones,
    upsertMilestone,
    deleteMilestone,
    togglePin
  }
})
