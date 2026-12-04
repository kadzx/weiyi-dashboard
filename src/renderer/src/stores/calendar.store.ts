import type { EventInput } from '@fullcalendar/core'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { CalendarEvent, Input } from '../../../shared/ipc-channels'
import { localDate } from '../../../shared/utils/dates'
import { getMilestonesInRange } from '../../../shared/utils/milestone'
import { eventApi } from '../api/event.api'
import { useMilestoneStore } from './milestone.store'
import { useTodoStore } from './todo.store'

function addDaysYmd(ymd: string, delta: number): string {
  const d = new Date(ymd + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + delta)
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

export const useCalendarStore = defineStore('calendar', () => {
  const events = ref<CalendarEvent[]>([])
  const rangeStart = ref<number>(Date.now() - 31 * 86400000)
  const rangeEnd = ref<number>(Date.now() + 31 * 86400000)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const eventById = computed<Map<string, CalendarEvent>>(() => {
    const map = new Map<string, CalendarEvent>()
    for (const item of events.value) map.set(item.id, item)
    return map
  })

  const calendarInputs = computed<EventInput[]>(() => {
    const todoStore = useTodoStore()
    const milestoneStore = useMilestoneStore()

    const eventItems: EventInput[] = events.value.map(ev => ({
      id: `event:${ev.id}`,
      title: ev.title,
      start: ev.isAllDay ? localDate(new Date(ev.startTime)) : ev.startTime,
      end: ev.isAllDay ? addDaysYmd(localDate(new Date(ev.endTime - 1)), 1) : ev.endTime,
      allDay: ev.isAllDay,
      editable: true,
      extendedProps: {
        kind: 'event',
        eventId: ev.id
      }
    }))

    const todoItems: EventInput[] = todoStore.scheduledTasks.map(task => ({
      id: `task:${task.id}`,
      title: `[待办] ${task.content}`,
      start: task.scheduledStart!,
      end: task.scheduledEnd!,
      allDay: false,
      editable: true,
      classNames: ['border', 'border-gray-400', 'bg-gray-100', 'text-gray-900'],
      extendedProps: {
        kind: 'task',
        taskId: task.id,
        docId: task.docId
      }
    }))

    const startYmd = localDate(new Date(rangeStart.value))
    const endYmd = localDate(new Date(rangeEnd.value))
    const milestoneMarkers = getMilestonesInRange(
      milestoneStore.milestones,
      startYmd,
      endYmd
    ).map((marker, index): EventInput => ({
      id: `milestone:${marker.milestoneId}:${marker.date}:${index}`,
      title:
        marker.kind === 'start'
          ? `${marker.icon || '📌'} ${marker.title} · 起始日`
          : `${marker.icon || '📌'} ${marker.title} · 第${marker.targetDays}天`,
      start: marker.date,
      allDay: true,
      editable: false,
      classNames: ['border', 'border-amber-400', 'bg-amber-50', 'text-amber-900'],
      extendedProps: {
        kind: 'milestone',
        milestoneId: marker.milestoneId
      }
    }))

    return [...eventItems, ...todoItems, ...milestoneMarkers]
  })

  async function setRange(startMs: number, endMs: number) {
    rangeStart.value = startMs
    rangeEnd.value = endMs
    await loadEvents()
  }

  async function loadEvents() {
    loading.value = true
    error.value = null
    try {
      events.value = await eventApi.list(rangeStart.value, rangeEnd.value)
    } catch (err) {
      error.value = err instanceof Error ? err.message : '加载日程失败'
    } finally {
      loading.value = false
    }
  }

  async function upsertEvent(input: Input<'event:upsert'>) {
    error.value = null
    const saved = await eventApi.upsert(input)
    await loadEvents()
    return saved
  }

  async function deleteEvent(id: string) {
    error.value = null
    await eventApi.remove(id)
    events.value = events.value.filter(item => item.id !== id)
  }

  return {
    events,
    rangeStart,
    rangeEnd,
    loading,
    error,
    eventById,
    calendarInputs,
    setRange,
    loadEvents,
    upsertEvent,
    deleteEvent
  }
})
