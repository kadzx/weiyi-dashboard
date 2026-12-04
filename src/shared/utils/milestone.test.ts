import { describe, expect, it } from 'vitest'
import type { Milestone } from '../ipc-channels'
import {
  calcElapsedDays,
  formatElapsedYMD,
  generateEntityId,
  getMilestonesInRange,
  getNextMilestone,
  isImageAsset,
  isMilestoneDay,
  isVideoAsset,
  milestoneDateForTarget,
  resolveMediaUrl
} from './milestone'

describe('milestone utilities', () => {
  it('computes elapsed days with and without start day', () => {
    expect(calcElapsedDays('2026-12-04', true, '2026-12-04')).toBe(1)
    expect(calcElapsedDays('2026-12-04', false, '2026-12-04')).toBe(0)
    expect(calcElapsedDays('2026-12-04', true, '2026-12-05')).toBe(2)
    expect(calcElapsedDays('2026-03-01', true, '2026-12-04')).toBe(279)
  })

  it('formats human-readable YMD duration', () => {
    expect(formatElapsedYMD('2026-07-01', '2026-12-04')).toBe('0 年 5 个月 3 天')
    expect(formatElapsedYMD('2025-12-04', '2026-12-04')).toBe('1 年 0 个月 0 天')
    expect(formatElapsedYMD('2026-12-10', '2026-12-04')).toBe('0 年 0 个月 0 天')
  })

  it('detects milestone checkpoints and computes next checkpoint', () => {
    expect(isMilestoneDay(30)).toBe(true)
    expect(isMilestoneDay(100)).toBe(true)
    expect(isMilestoneDay(730)).toBe(true)
    expect(isMilestoneDay(42)).toBe(false)

    expect(getNextMilestone(12)).toEqual({ target: 30, remaining: 18 })
    expect(getNextMilestone(279)).toEqual({ target: 365, remaining: 86 })
    expect(getNextMilestone(1000)).toEqual({ target: 1095, remaining: 95 })
  })

  it('computes calendar markers for start dates and checkpoints within range', () => {
    const milestones: Milestone[] = [
      {
        id: '20260101000000-abc1234',
        title: '阅读',
        startDate: '2026-09-01',
        includeStartDay: true,
        icon: '📚',
        isPinned: true,
        linkedTag: null,
        linkedDocId: null,
        remindMilestones: true,
        createdAt: 1000
      }
    ]
    expect(milestoneDateForTarget('2026-09-01', 100, true)).toBe('2026-12-09')
    const markers = getMilestonesInRange(milestones, '2026-12-01', '2026-12-31')
    expect(markers).toEqual([
      {
        milestoneId: '20260101000000-abc1234',
        title: '阅读',
        icon: '📚',
        date: '2026-12-09',
        kind: 'checkpoint',
        targetDays: 100
      }
    ])
  })

  it('generates valid entity IDs and resolves relative media URLs', () => {
    const id = generateEntityId(new Date(2026, 11, 4, 11, 30, 5))
    expect(id).toMatch(/^20261204113005-[a-z0-9]{7}$/)

    expect(isVideoAsset('assets/clip.MP4')).toBe(true)
    expect(isImageAsset('assets/pic.png')).toBe(true)
    expect(
      resolveMediaUrl('http://127.0.0.1:54321/uuid-1/assets/', '../assets/vid 1.mp4')
    ).toBe('http://127.0.0.1:54321/uuid-1/assets/vid%201.mp4')
  })
})
