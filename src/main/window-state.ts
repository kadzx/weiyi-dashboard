import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { screen, type BrowserWindow, type Rectangle } from 'electron'
import { z } from 'zod'
import { atomicWrite, isMissing } from './storage/files'

const stateSchema = z.object({
  bounds: z.object({
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int().positive(),
    height: z.number().int().positive()
  }),
  maximized: z.boolean()
})

export const minimumWindow = { width: 620, height: 460 }
const defaultWindow = { width: 1120, height: 760 }
type State = z.infer<typeof stateSchema>

export function fitWindowBounds(saved: Rectangle | undefined, workArea: Rectangle): Rectangle {
  const width = Math.min(workArea.width, Math.max(minimumWindow.width, saved?.width ?? defaultWindow.width))
  const height = Math.min(workArea.height, Math.max(minimumWindow.height, saved?.height ?? defaultWindow.height))
  const lastX = workArea.x + workArea.width - width
  const lastY = workArea.y + workArea.height - height
  const visibleTitle = saved && saved.y >= workArea.y && saved.y + 32 <= workArea.y + workArea.height &&
    Math.min(saved.x + saved.width, workArea.x + workArea.width) - Math.max(saved.x, workArea.x) >= 100
  return {
    width,
    height,
    x: visibleTitle ? Math.max(workArea.x, Math.min(lastX, saved.x)) : Math.round((workArea.x + lastX) / 2),
    y: visibleTitle ? Math.max(workArea.y, Math.min(lastY, saved.y)) : Math.round((workArea.y + lastY) / 2)
  }
}

export async function readWindowState(userData: string) {
  let state: State | undefined
  try {
    state = stateSchema.parse(JSON.parse(await readFile(path.join(userData, 'window-state.json'), 'utf8')))
  } catch (error) {
    if (!isMissing(error)) console.error('无法读取主窗口布局', error)
  }
  const display = state ? screen.getDisplayMatching(state.bounds) : screen.getPrimaryDisplay()
  return { bounds: fitWindowBounds(state?.bounds, display.workArea), maximized: state?.maximized ?? false }
}

export async function saveWindowState(userData: string, window: BrowserWindow) {
  if (window.isDestroyed()) return
  const state: State = { bounds: window.getNormalBounds(), maximized: window.isMaximized() }
  await atomicWrite(path.join(userData, 'window-state.json'), JSON.stringify(state) + '\n')
}
