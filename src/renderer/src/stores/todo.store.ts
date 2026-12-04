import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Input, Task } from '../../../shared/ipc-channels'
import { localDate } from '../../../shared/utils/dates'
import { todoApi } from '../api/todo.api'
import { useEditorStore } from './editor.store'
import { useWorkspaceStore } from './workspace.store'

export type TodoFilter = 'all' | 'todo' | 'done'

export const useTodoStore = defineStore('todo', () => {
  const tasks = ref<Task[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const today = ref(localDate())
  const statusFilter = ref<TodoFilter>('all')
  let taskLoad = 0

  const visibleTasks = computed(() => {
    if (statusFilter.value === 'all') return tasks.value.filter(t => t.status !== 'cancelled')
    return tasks.value.filter(t => t.status === statusFilter.value)
  })

  const overdueTasks = computed(() =>
    tasks.value.filter(t => t.status === 'todo' && t.dueDate !== null && t.dueDate < today.value)
  )

  const todayTasks = computed(() =>
    visibleTasks.value.filter(t => t.dueDate === today.value)
  )

  const upcomingTasks = computed(() =>
    visibleTasks.value.filter(t => t.dueDate !== null && t.dueDate > today.value)
  )

  const backlogTasks = computed(() =>
    visibleTasks.value.filter(t => t.dueDate === null)
  )

  const unscheduledForCalendar = computed(() =>
    tasks.value.filter(t => t.status === 'todo' && t.scheduledStart === null)
  )

  const scheduledTasks = computed(() =>
    tasks.value.filter(
      t => t.status !== 'cancelled' && t.scheduledStart !== null && t.scheduledEnd !== null
    )
  )

  function refreshToday() {
    const current = localDate()
    if (today.value !== current) today.value = current
  }

  function setFilter(filter: TodoFilter) {
    statusFilter.value = filter
  }

  async function loadTasks() {
    const request = ++taskLoad
    loading.value = true
    error.value = null
    try {
      const result = await todoApi.list({})
      if (request === taskLoad) tasks.value = result
    } catch (err) {
      if (request === taskLoad) error.value = err instanceof Error ? err.message : '加载待办失败'
    } finally {
      if (request === taskLoad) loading.value = false
    }
  }

  async function toggleTask(id: string, done: boolean) {
    error.value = null
    try {
      await flushTaskNote(id)
      const updated = await todoApi.toggle(id, done)
      if (done && updated.repeat) await Promise.all([loadTasks(), useWorkspaceStore().refreshTree()])
      tasks.value = tasks.value.map(item => (item.id === id ? updated : item))
      await useEditorStore().syncIfActiveDocMutated(updated.docId)
    } catch (err) {
      error.value = err instanceof Error ? err.message : '更新待办失败'
    }
  }

  async function postponeOverdue() {
    error.value = null
    refreshToday()
    try {
      await todoApi.postponeOverdue(today.value)
      await loadTasks()
      await useEditorStore().syncIfActiveDocMutated()
    } catch (err) {
      error.value = err instanceof Error ? err.message : '顺延待办失败'
    }
  }

  async function scheduleTask(id: string, startTime: number, endTime: number) {
    error.value = null
    try {
      await flushTaskNote(id)
      const updated = await todoApi.schedule(id, startTime, endTime)
      tasks.value = tasks.value.map(item => (item.id === id ? updated : item))
      await useEditorStore().syncIfActiveDocMutated(updated.docId)
    } catch (err) {
      error.value = err instanceof Error ? err.message : '排期写入失败'
      throw err
    }
  }

  async function updateOptions(input: Input<'todo:options'>) {
    await flushTaskNote(input.id)
    const updated = await todoApi.options(input)
    tasks.value = tasks.value.map(item => item.id === updated.id ? updated : item)
    await useEditorStore().syncIfActiveDocMutated(updated.docId)
  }

  async function flushTaskNote(taskId: string) {
    const source = tasks.value.find(task => task.id === taskId)?.docId
    const editor = useEditorStore()
    if (source && editor.activeDoc?.id === source && !(await editor.flush())) {
      throw new Error('请先处理笔记的保存错误')
    }
  }

  async function clearSchedule(id: string) {
    error.value = null
    try {
      await flushTaskNote(id)
      const task = await todoApi.clearSchedule(id)
      tasks.value = tasks.value.map(item => item.id === id ? task : item)
      await useEditorStore().syncIfActiveDocMutated(task.docId)
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '取消排期失败'
      return false
    }
  }

  async function addTask(input: Input<'todo:create'>) {
    error.value = null
    const editor = useEditorStore()
    try {
      if (editor.activeDoc?.dailyDate === input.date && !(await editor.flush())) {
        throw new Error('请先处理日记的保存错误')
      }
      const task = await todoApi.create(input)
      await Promise.all([loadTasks(), useWorkspaceStore().refreshTree()])
      await editor.syncIfActiveDocMutated(task.docId)
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '添加待办失败'
      return false
    }
  }

  return {
    tasks,
    loading,
    error,
    today,
    statusFilter,
    overdueTasks,
    todayTasks,
    upcomingTasks,
    backlogTasks,
    unscheduledForCalendar,
    scheduledTasks,
    refreshToday,
    setFilter,
    loadTasks,
    toggleTask,
    postponeOverdue,
    scheduleTask,
    clearSchedule,
    addTask,
    updateOptions
  }
})
