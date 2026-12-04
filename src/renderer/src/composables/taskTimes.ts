import { localDate } from '../../../shared/utils/dates'

export function localDateTime(value: number) {
  const date = new Date(value)
  const pad = (field: number) => String(field).padStart(2, '0')
  return localDate(date) + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}

export function parseTaskTimes(start: string, end: string) {
  if (!start || !end) throw new Error('请填写开始和结束时间')
  const startTime = new Date(start).getTime()
  const endTime = new Date(end).getTime()
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) ||
      localDateTime(startTime) !== start || localDateTime(endTime) !== end) {
    throw new Error('请选择有效的本地日期和时间')
  }
  if (endTime <= startTime) throw new Error('结束时间必须晚于开始时间')
  return { startTime, endTime }
}
