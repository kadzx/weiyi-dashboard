import type { Milestone } from '../ipc-channels'
import { countUp, localDate } from './dates'

export const MILESTONE_CHECKPOINTS = [30, 100, 200, 365, 500, 1000] as const

export interface CalendarMilestoneMarker {
  milestoneId: string
  title: string
  icon: string
  date: string
  kind: 'start' | 'checkpoint'
  targetDays?: number
}

const VIDEO_EXTS = ['.mp4', '.webm', '.mov', '.m4v']
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp']

export function calcElapsedDays(
  startDate: string,
  includeStartDay: boolean,
  today = localDate()
): number {
  return countUp(startDate, today, includeStartDay).days
}

export function formatElapsedYMD(startDate: string, today = localDate()): string {
  const { years, months, remainingDays } = countUp(startDate, today, true)
  return `${years} 年 ${months} 个月 ${remainingDays} 天`
}

export function isMilestoneDay(days: number): boolean {
  if (days <= 0) return false
  return (MILESTONE_CHECKPOINTS as readonly number[]).includes(days) || days % 365 === 0
}

export function getNextMilestone(currentDays: number): { target: number; remaining: number } {
  const normalized = Math.max(0, currentDays)
  for (const target of MILESTONE_CHECKPOINTS) {
    if (target > normalized) {
      return { target, remaining: target - normalized }
    }
  }
  const target = (Math.floor(normalized / 365) + 1) * 365
  return { target, remaining: target - normalized }
}

export function milestoneDateForTarget(
  startDate: string,
  targetDays: number,
  includeStartDay: boolean
): string {
  const base = new Date(startDate + 'T00:00:00Z')
  const offset = targetDays - (includeStartDay ? 1 : 0)
  base.setUTCDate(base.getUTCDate() + offset)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${base.getUTCFullYear()}-${pad(base.getUTCMonth() + 1)}-${pad(base.getUTCDate())}`
}

export function getMilestonesInRange(
  milestones: readonly Milestone[],
  rangeStartDate: string,
  rangeEndDate: string
): CalendarMilestoneMarker[] {
  const markers: CalendarMilestoneMarker[] = []
  for (const milestone of milestones) {
    if (milestone.startDate >= rangeStartDate && milestone.startDate <= rangeEndDate) {
      markers.push({
        milestoneId: milestone.id,
        title: milestone.title,
        icon: milestone.icon,
        date: milestone.startDate,
        kind: 'start'
      })
    }

    for (const target of MILESTONE_CHECKPOINTS) {
      const date = milestoneDateForTarget(milestone.startDate, target, milestone.includeStartDay)
      if (date >= rangeStartDate && date <= rangeEndDate) {
        markers.push({
          milestoneId: milestone.id,
          title: milestone.title,
          icon: milestone.icon,
          date,
          kind: 'checkpoint',
          targetDays: target
        })
      }
    }

    // Annual checkpoints beyond 1000 days (3 * 365 = 1095, 4 * 365 = 1460, ...)
    for (let year = 3; ; year++) {
      const target = year * 365
      const date = milestoneDateForTarget(milestone.startDate, target, milestone.includeStartDay)
      if (date > rangeEndDate) break
      if (date >= rangeStartDate) {
        markers.push({
          milestoneId: milestone.id,
          title: milestone.title,
          icon: milestone.icon,
          date,
          kind: 'checkpoint',
          targetDays: target
        })
      }
    }
  }
  return markers
}

export function generateEntityId(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const prefix =
    String(date.getFullYear()) +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) +
    pad(date.getHours()) +
    pad(date.getMinutes()) +
    pad(date.getSeconds())

  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let suffix = ''
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(7)
    globalThis.crypto.getRandomValues(bytes)
    for (const byte of bytes) suffix += alphabet[byte % alphabet.length]
  } else {
    for (let index = 0; index < 7; index++) {
      suffix += alphabet[Math.floor(Math.random() * alphabet.length)]
    }
  }
  return `${prefix}-${suffix}`
}

function normalizedExt(filePath: string): string {
  const clean = filePath.split(/[?#]/)[0]
  const dot = clean.lastIndexOf('.')
  return dot >= 0 ? clean.slice(dot).toLowerCase() : ''
}

export function isVideoAsset(filePath: string): boolean {
  return VIDEO_EXTS.includes(normalizedExt(filePath))
}

export function isImageAsset(filePath: string): boolean {
  return IMAGE_EXTS.includes(normalizedExt(filePath))
}

export function extractAssetRelativePath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').trim()
  const idx = normalized.lastIndexOf('/assets/')
  if (idx >= 0) return 'assets/' + normalized.slice(idx + '/assets/'.length)
  if (normalized.startsWith('assets/')) return normalized
  if (normalized.startsWith('../assets/')) return normalized.slice(3)
  const name = normalized.split('/').at(-1) ?? normalized
  return `assets/${name}`
}

export function resolveMediaUrl(mediaBaseUrl: string, relativePath: string): string {
  if (!mediaBaseUrl) return ''
  const cleanBase = mediaBaseUrl.endsWith('/') ? mediaBaseUrl : mediaBaseUrl + '/'
  const filename = extractAssetRelativePath(relativePath).slice('assets/'.length)
  return cleanBase + encodeURIComponent(filename)
}
