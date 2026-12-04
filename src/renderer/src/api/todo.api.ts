import type { Input, Task } from '../../../shared/ipc-channels'
import { callApi } from './ipc'

export const todoApi = {
  list: (params: { date?: string; status?: 'todo' | 'done' | 'cancelled' } = {}): Promise<Task[]> =>
    callApi('todo:list', params),
  create: (input: Input<'todo:create'>) => callApi('todo:create', input),
  options: (input: Input<'todo:options'>) => callApi('todo:options', input),
  clearSchedule: (id: string) => callApi('todo:clear-schedule', { id }),
  toggle: (id: string, done: boolean): Promise<Task> => callApi('todo:toggle', { id, done }),
  postponeOverdue: (date: string): Promise<number> => callApi('todo:postpone-overdue', { date }),
  schedule: (id: string, startTime: number, endTime: number): Promise<Task> =>
    callApi('todo:schedule', { id, startTime, endTime })
}
