import type { CalendarEvent, Input } from '../../../shared/ipc-channels'
import { callApi } from './ipc'

export const eventApi = {
  list: (startTime: number, endTime: number): Promise<CalendarEvent[]> =>
    callApi('event:list', { startTime, endTime }),
  upsert: (input: Input<'event:upsert'>): Promise<CalendarEvent> => callApi('event:upsert', input),
  remove: (id: string): Promise<null> => callApi('event:delete', { id })
}
