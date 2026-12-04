import { app, BrowserWindow, dialog } from 'electron'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { fileChangedChannel, openNoteChannel } from '../shared/ipc-channels'
import { registerIpc } from './ipc/handlers'
import { services } from './services/handlers'
import { startReminders } from './services/reminders'
import { WorkspaceSession } from './services/workspace-session'
import { BackendError } from './storage/files'
import { backendSmoke } from './smoke'
import { desktopSmoke } from './smoke-desktop'

const testing = process.argv.includes('--backend-smoke')

async function main(userData = app.getPath('userData'), visible = true) {
  app.setAppUserModelId('Weiyi.Dashboard')
  const window = new BrowserWindow({
    width: 1024, height: 720, show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      nodeIntegration: false, contextIsolation: true, sandbox: true
    }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  const session = await WorkspaceSession.open(
    path.join(userData, 'workspace-settings.json'),
    path.join(userData, 'workspace'), visible ? process.env.WEIYI_WORKSPACE : undefined, relative => {
    if (!window.isDestroyed()) window.webContents.send(fileChangedChannel, relative)
  })
  const previews = new Map<number, { window: BrowserWindow; id: string; collections: Set<string> }>()
  let stopReminders = startReminders(session.workspace)

  async function loadWindow(target: BrowserWindow, query: Record<string, string> = {}) {
    if (process.env.ELECTRON_RENDERER_URL) {
      const url = new URL(process.env.ELECTRON_RENDERER_URL)
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
      await target.loadURL(url.href)
    } else await target.loadFile(path.join(__dirname, '../renderer/index.html'), { query })
  }

  const unregister = registerIpc(window.webContents, () => {
    if (session.busy) throw new BackendError('BUSY', '正在切换工作区')
    return services(session.workspace, window, {
      'workspace:recent': () => session.recent(),
      'workspace:switch': async ({ recent }) => {
        const result = await session.select(window, recent, () => {
          stopReminders()
          for (const preview of previews.values()) preview.window.destroy()
        })
        if (result) {
          stopReminders = startReminders(session.workspace)
          setImmediate(() => { if (!window.isDestroyed()) window.webContents.reload() })
        }
        return result
      },
      'doc:preview': async ({ id, blockId }) => {
        const workspace = session.workspace
        const note = await workspace.run(() => workspace.read(id))
        if (session.busy || workspace !== session.workspace) throw new BackendError('BUSY', '正在切换工作区')
        const existing = [...previews.values()].find(preview => preview.id === id)
        const query: Record<string, string> = { preview: id }
        if (blockId) query.block = blockId
        const collections = new Set([...note.content.matchAll(/(?:^|\n)\s*\{\{list:(\d{14}-[a-z0-9]{7})\}\}\s*(?=\n|$)/g)].map(match => match[1]))
        if (existing) {
          existing.collections = collections
          await loadWindow(existing.window, query)
          existing.window.focus()
          return null
        }
        const preview = new BrowserWindow({
          parent: window, width: 740, height: 560, title: note.title, show: false, autoHideMenuBar: true,
          webPreferences: {
            preload: path.join(__dirname, '../preload/index.js'),
            nodeIntegration: false, contextIsolation: true, sandbox: true
          }
        })
        const contentsId = preview.webContents.id
        previews.set(contentsId, { window: preview, id, collections })
        preview.on('closed', () => previews.delete(contentsId))
        preview.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
        preview.webContents.on('will-navigate', event => event.preventDefault())
        try { await loadWindow(preview, query); if (visible) preview.show() }
        catch (error) { if (!preview.isDestroyed()) preview.destroy(); throw error }
        return null
      },
      'doc:open-main': async ({ id, blockId }) => {
        await session.workspace.run(() => session.workspace.read(id))
        window.show()
        window.focus()
        window.webContents.send(openNoteChannel, { id, blockId })
        return null
      }
    })
  }, (sender, channel, payload) => {
    const preview = previews.get(sender.id)
    if (!preview) return false
    if (channel === 'workspace:get-media-url') return true
    if (channel === 'organizer:collection') {
      return typeof payload === 'object' && payload !== null && 'id' in payload &&
        typeof payload.id === 'string' && preview.collections.has(payload.id)
    }
    return (channel === 'doc:read' || channel === 'doc:open-main') &&
      typeof payload === 'object' && payload !== null && 'id' in payload && payload.id === preview.id
  })
  const dispose = async () => {
    stopReminders()
    unregister()
    for (const preview of previews.values()) preview.window.destroy()
    await session.workspace.close()
    if (!window.isDestroyed()) window.destroy()
  }
  let closing = false
  let closed = false
  if (visible) app.on('before-quit', event => {
    if (closed) return
    event.preventDefault()
    if (closing) return
    closing = true
    void dispose().catch(console.error).finally(() => { closed = true; app.quit() })
  })
  await loadWindow(window)
  if (visible) window.show()
  return { window, dispose }
}

if (!testing && !app.requestSingleInstanceLock()) app.quit()
else {
  app.on('window-all-closed', () => { if (!testing) app.quit() })
  void app.whenReady().then(async () => {
    if (testing) {
      await backendSmoke()
      await desktopSmoke(root => main(root, false))
      if (process.env.WEIYI_SMOKE_REPORT) await writeFile(process.env.WEIYI_SMOKE_REPORT, 'passed')
      app.exit(0)
    } else await main()
  }).catch(async error => {
    console.error(error)
    if (testing && process.env.WEIYI_SMOKE_REPORT) {
      await writeFile(process.env.WEIYI_SMOKE_REPORT, error instanceof Error ? error.stack ?? error.message : String(error))
        .catch(console.error)
    }
    if (!testing) dialog.showErrorBox('无法启动 Weiyi Dashboard', error instanceof Error ? error.message : String(error))
    app.exit(1)
  })
}
