export function localDate(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
}

function utcDate(value: string): Date {
  return new Date(value + 'T00:00:00Z')
}

export function countUp(startDate: string, today: string, includeStartDay: boolean) {
  const start = utcDate(startDate)
  const end = utcDate(today)
  const days = Math.round((end.getTime() - start.getTime()) / 86400000) + Number(includeStartDay)
  if (end < start) return { days, years: 0, months: 0, remainingDays: 0 }

  function addMonths(months: number) {
    const result = new Date(start)
    const day = result.getUTCDate()
    result.setUTCDate(1)
    result.setUTCMonth(result.getUTCMonth() + months + 1, 0)
    result.setUTCDate(Math.min(result.getUTCDate(), day))
    return result
  }

  let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    end.getUTCMonth() - start.getUTCMonth()
  if (addMonths(months) > end) months--
  return {
    days, years: Math.floor(months / 12), months: months % 12,
    remainingDays: Math.round((end.getTime() - addMonths(months).getTime()) / 86400000)
  }
}
