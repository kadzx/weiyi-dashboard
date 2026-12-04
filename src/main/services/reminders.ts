import { Notification } from 'electron'
import { localDate } from '../../shared/utils/dates'
import type { Workspace } from './workspace'

export function startReminders(workspace: Workspace) {
  let previous = Date.now() - 60000
  const seen = new Map<string, number>()
  const tick = () => void workspace.run(async () => {
    await workspace.maintainRecurringTasks()
    if (!Notification.isSupported()) return
    const now = Date.now()
    const today = localDate(new Date(now))
    for (const [key, expiry] of seen) if (expiry < now) seen.delete(key)
    function show(key: string, title: string, body: string) {
      if (seen.has(key)) return
      new Notification({ title, body }).show()
      seen.set(key, now + 2 * 86400000)
    }
    for (const task of workspace.taskReminders(previous, now)) {
      show('task:' + task.id + ':' + task.scheduledStart, task.content, '待办提醒 · ' + new Date(task.scheduledStart!).toLocaleString())
    }
    for (const event of workspace.eventReminders(previous, now)) {
      show('event:' + event.id + ':' + event.startTime, event.title, '日程开始时间 ' + new Date(event.startTime).toLocaleString())
    }
    for (const milestone of workspace.listMilestones(today)) {
      const { days } = milestone
      if (!milestone.remindMilestones || days <= 0) continue
      if ([30, 100, 200, 365, 500, 1000].includes(days) || days % 365 === 0) {
        show('milestone:' + milestone.id + ':' + today, milestone.title, '第 ' + days + ' 天')
      }
    }
    previous = now
  }).catch(error => console.error('提醒检查失败', error))
  tick()
  const timer = setInterval(tick, 60000)
  return () => clearInterval(timer)
}
