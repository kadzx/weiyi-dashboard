<script setup lang="ts">
import type {
  CalendarOptions,
  DateSelectArg,
  DatesSetArg,
  EventClickArg,
  EventDropArg
} from '@fullcalendar/core'
import zhCnLocale from '@fullcalendar/core/locales/zh-cn'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin, {
  Draggable,
  type DropArg,
  type EventResizeDoneArg
} from '@fullcalendar/interaction'
import timeGridPlugin from '@fullcalendar/timegrid'
import FullCalendar from '@fullcalendar/vue3'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { CalendarEvent, Input, Task } from '../../../shared/ipc-channels'
import EventFormModal from '../components/calendar/EventFormModal.vue'
import TaskScheduleDialog from '../components/todo/TaskScheduleDialog.vue'
import TodoCreateForm from '../components/todo/TodoCreateForm.vue'
import TodoItemRow from '../components/todo/TodoItemRow.vue'
import { useCalendarStore } from '../stores/calendar.store'
import { useEditorStore } from '../stores/editor.store'
import { useMilestoneStore } from '../stores/milestone.store'
import { useTodoStore } from '../stores/todo.store'
import { useWorkspaceStore } from '../stores/workspace.store'

const calendarStore = useCalendarStore()
const todoStore = useTodoStore()
const milestoneStore = useMilestoneStore()
const editorStore = useEditorStore()
const workspaceStore = useWorkspaceStore()

const draggableContainer = ref<HTMLElement | null>(null)
let draggableInstance: Draggable | null = null

const modalOpen = ref(false)
const editingEvent = ref<CalendarEvent | null>(null)
const defaultStartMs = ref(Date.now())
const defaultEndMs = ref(Date.now() + 3600000)
const actionError = ref<string | null>(null)
const scheduling = ref<{ task: Task; suggestedStart?: number }>()
const addingTask = ref(false)

function docTitle(docId: string): string {
  return workspaceStore.docById.get(docId)?.title ?? docId
}

function openCreateModal(startMs = Date.now(), endMs = Date.now() + 3600000) {
  editingEvent.value = null
  defaultStartMs.value = startMs
  defaultEndMs.value = endMs > startMs ? endMs : startMs + 3600000
  modalOpen.value = true
}

function handleDatesSet(info: DatesSetArg) {
  void calendarStore.setRange(info.start.getTime(), info.end.getTime())
}

function handleSelect(info: DateSelectArg) {
  openCreateModal(info.start.getTime(), info.end.getTime())
}

async function handleEventClick(info: EventClickArg) {
  const kind = info.event.extendedProps.kind as string | undefined
  if (kind === 'event') {
    const eventId = String(info.event.extendedProps.eventId ?? '')
    const found = calendarStore.eventById.get(eventId) ?? null
    if (found) {
      editingEvent.value = found
      defaultStartMs.value = found.startTime
      defaultEndMs.value = found.endTime
      modalOpen.value = true
    }
    return
  }
  if (kind === 'task') {
    const task = todoStore.tasks.find(item => item.id === info.event.extendedProps.taskId)
    if (task) scheduling.value = { task }
    return
  }
  if (kind === 'milestone') {
    const milestoneId = String(info.event.extendedProps.milestoneId ?? '')
    if (milestoneId) {
      await milestoneStore.selectMilestone(milestoneId)
      await workspaceStore.setActiveView('milestones')
    }
  }
}

function handleTaskDrop(info: DropArg) {
  const task = todoStore.tasks.find(item => item.id === info.draggedEl.dataset.taskId)
  if (task) scheduling.value = { task, suggestedStart: info.date.getTime() }
}

async function persistMovedItem(info: EventDropArg | EventResizeDoneArg) {
  const kind = info.event.extendedProps.kind as string | undefined
  const startMs = info.event.start?.getTime()
  const oldStart = info.oldEvent.start?.getTime()
  const oldEnd = info.oldEvent.end?.getTime()
  const endMs = info.event.end?.getTime() ??
    (startMs !== undefined && oldStart !== undefined && oldEnd !== undefined ? startMs + oldEnd - oldStart : undefined)
  if (startMs === undefined || endMs === undefined || endMs <= startMs || (kind === 'task' && info.event.allDay)) {
    info.revert()
    return
  }
  actionError.value = null
  try {
    if (kind === 'task') {
      const taskId = String(info.event.extendedProps.taskId ?? '')
      await todoStore.scheduleTask(taskId, startMs, endMs)
    } else if (kind === 'event') {
      const eventId = String(info.event.extendedProps.eventId ?? '')
      const existing = calendarStore.eventById.get(eventId)
      if (!existing) {
        info.revert()
        return
      }
      await calendarStore.upsertEvent({
        id: existing.id,
        title: existing.title,
        startTime: startMs,
        endTime: endMs,
        isAllDay: info.event.allDay,
        linkedDocId: existing.linkedDocId,
        remindBeforeMin: existing.remindBeforeMin,
        notes: existing.notes
      })
    } else {
      info.revert()
    }
  } catch (err) {
    info.revert()
    actionError.value = err instanceof Error ? err.message : '更新排期失败'
  }
}

const calendarOptions = computed<CalendarOptions>(() => ({
  plugins: [dayGridPlugin, timeGridPlugin, interactionPlugin],
  locale: zhCnLocale,
  initialView: 'timeGridWeek',
  headerToolbar: {
    left: 'prev,next today',
    center: 'title',
    right: 'dayGridMonth,timeGridWeek,timeGridDay'
  },
  height: '100%',
  editable: true,
  droppable: true,
  selectable: true,
  nowIndicator: true,
  events: calendarStore.calendarInputs,
  datesSet: handleDatesSet,
  select: handleSelect,
  eventClick: handleEventClick,
  drop: handleTaskDrop,
  eventDrop: persistMovedItem,
  eventResize: persistMovedItem
}))

async function handleSaveEvent(payload: Input<'event:upsert'>) {
  actionError.value = null
  try {
    await calendarStore.upsertEvent(payload)
    modalOpen.value = false
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : '保存日程失败'
  }
}

async function handleRemoveEvent(id: string) {
  actionError.value = null
  try {
    await calendarStore.deleteEvent(id)
    modalOpen.value = false
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : '删除日程失败'
  }
}

async function jumpToDoc(docId: string) {
  await editorStore.openDocument(docId)
  await workspaceStore.setActiveView('notes')
}

onMounted(() => {
  if (draggableContainer.value) {
    draggableInstance = new Draggable(draggableContainer.value, {
      itemSelector: '.fc-draggable-todo',
      eventData: el => ({
        title: `[待办] ${el.dataset.taskTitle ?? ''}`,
        create: false,
        extendedProps: {
          taskId: el.dataset.taskId ?? ''
        }
      })
    })
  }
})

onUnmounted(() => {
  draggableInstance?.destroy()
  draggableInstance = null
})
</script>

<template>
  <div class="flex-1 min-w-0 flex bg-white overflow-hidden">
    <div class="flex-1 min-w-0 flex flex-col overflow-hidden">
      <header class="border-b border-gray-300 px-4 py-2 flex items-center justify-between gap-2">
        <div>
          <h1 class="text-base font-semibold">日历与时间排期</h1>
          <p class="text-xs text-gray-500">框选时间格新建日程，或从右侧拖入待办后填写起止时间</p>
        </div>
        <button type="button" class="border border-gray-300 px-2 py-1 text-xs" @click="addingTask = !addingTask">{{ addingTask ? '收起添加' : '新建待办' }}</button>
        <button
          type="button"
          class="border border-gray-700 bg-gray-900 text-white px-3 py-1 text-xs cursor-pointer"
          @click="openCreateModal()"
        >
          + 新建日程
        </button>
      </header>

      <div v-if="actionError || calendarStore.error" class="border-b border-red-300 bg-red-50 px-4 py-1.5 text-xs text-red-700">
        {{ actionError || calendarStore.error }}
      </div>

      <TodoCreateForm v-if="addingTask" @created="addingTask = false" />
      <div class="flex-1 min-h-0 p-3">
        <FullCalendar :options="calendarOptions" />
      </div>
    </div>

    <aside class="w-72 shrink-0 border-l border-gray-300 bg-gray-50 flex flex-col overflow-hidden">
      <div class="border-b border-gray-300 px-3 py-2">
        <div class="text-xs font-semibold text-gray-700">
          待排期 Todo ({{ todoStore.unscheduledForCalendar.length }})
        </div>
        <div class="text-[11px] text-gray-500">拖到周视图 / 日视图时间格即可排期</div>
      </div>

      <div ref="draggableContainer" class="flex-1 overflow-y-auto p-2 space-y-2">
        <div
          v-if="todoStore.unscheduledForCalendar.length === 0"
          class="border border-dashed border-gray-300 bg-white p-3 text-xs text-gray-500"
        >
          所有未完成待办均已排期
        </div>
        <TodoItemRow
          v-for="task in todoStore.unscheduledForCalendar"
          :key="task.id"
          :task="task"
          :doc-title="docTitle(task.docId)"
          draggable-for-calendar
          @toggle="(id, done) => todoStore.toggleTask(id, done)"
          @open-doc="jumpToDoc"
          @schedule="scheduling = { task: $event }"
        />
      </div>
    </aside>

    <TaskScheduleDialog v-if="scheduling" :task="scheduling.task" :suggested-start="scheduling.suggestedStart"
      @close="scheduling = undefined" @source="(id, blockId) => { scheduling = undefined; editorStore.openReferenceTab(id, blockId) }" />
    <EventFormModal
      :open="modalOpen"
      :initial-event="editingEvent"
      :default-start-ms="defaultStartMs"
      :default-end-ms="defaultEndMs"
      :documents="workspaceStore.allDocuments"
      @close="modalOpen = false"
      @save="handleSaveEvent"
      @remove="handleRemoveEvent"
    />
  </div>
</template>
