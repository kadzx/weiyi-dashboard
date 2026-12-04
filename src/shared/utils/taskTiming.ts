export const taskFrequencies = ['daily', 'weekdays', 'weekly'] as const
export type TaskRepeat = (typeof taskFrequencies)[number]

const repeatPattern = /@repeat\((daily|weekdays|weekly)\)/
const reminderPattern = /@remind\((\d{1,4})\)/
const seriesPattern = /@series\((\d{14}-[a-z0-9]{7})\)/

export function readTaskTiming(text: string) {
  const reminder = reminderPattern.exec(text)?.[1]
  const minutes = reminder === undefined ? null : Number(reminder)
  return {
    repeat: (repeatPattern.exec(text)?.[1] as TaskRepeat | undefined) ?? null,
    remindBeforeMin: minutes !== null && minutes <= 1440 ? minutes : null,
    seriesId: seriesPattern.exec(text)?.[1] ?? null
  }
}

export function stripTaskTiming(text: string) {
  return text.replace(repeatPattern, '').replace(reminderPattern, '').replace(seriesPattern, '')
}

export function writeTaskTiming(repeat: TaskRepeat | null, reminder: number | null, seriesId: string | null) {
  return (repeat ? ' @repeat(' + repeat + ')' : '') +
    (reminder !== null ? ' @remind(' + reminder + ')' : '') +
    (seriesId ? ' @series(' + seriesId + ')' : '')
}

export function nextTaskDate(from: string, repeat: TaskRepeat, today: string) {
  const start = new Date(from + 'T00:00:00Z')
  const now = new Date(today + 'T00:00:00Z')
  const days = Math.round((now.getTime() - start.getTime()) / 86400000)
  const step = repeat === 'weekly' ? 7 : 1
  start.setUTCDate(start.getUTCDate() + Math.max(step, Math.ceil(days / step) * step))
  if (repeat === 'weekdays') {
    while (start.getUTCDay() === 0 || start.getUTCDay() === 6) start.setUTCDate(start.getUTCDate() + 1)
  }
  return [String(start.getUTCFullYear()).padStart(4, '0'),
    String(start.getUTCMonth() + 1).padStart(2, '0'), String(start.getUTCDate()).padStart(2, '0')].join('-')
}

export function shiftTaskTime(time: number, from: string, to: string) {
  const first = new Date(from + 'T00:00:00Z')
  const next = new Date(to + 'T00:00:00Z')
  const date = new Date(time)
  date.setDate(date.getDate() + Math.round((next.getTime() - first.getTime()) / 86400000))
  return date.getTime()
}
