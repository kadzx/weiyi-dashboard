import { randomUUID } from 'node:crypto'
import { app, BrowserWindow, dialog } from 'electron'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { fileChangedChannel, openNoteChannel, prepareCloseChannel } from '../shared/ipc-channels'
import { registerIpc } from './ipc/handlers'
import { services } from './services/handlers'
import { startReminders } from './services/reminders'
import { WorkspaceSession } from './services/workspace-session'
import { BackendError } from './storage/files'
import { backendSmoke } from './smoke'
import { desktopSmoke } from './smoke-desktop'
import { minimumWindow, readWindowState, saveWindowState } from './window-state'

const testing = process.argv.includes('--backend-smoke')

function focusWindow(window: BrowserWindow) {
  if (window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  if (!window.isVisible()) window.show()
  window.focus()
}

async function main(userData = app.getPath('userData'), visible = true) {
  app.setAppUserModelId('Weiyi.Dashboard')
  const placement = await readWindowState(userData)
  const window = new BrowserWindow({
    ...placement.bounds,
    minWidth: Math.min(minimumWindow.width, placement.bounds.width),
    minHeight: Math.min(minimumWindow.height, placement.bounds.height),
    show: false, autoHideMenuBar: true, backgroundColor: '#f6f8fc',
    ...(process.platform === 'win32' ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#f6f8fc', symbolColor: '#29374d', height: 40 }
    } as const : {}),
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
  const previews = new Map<number, {
    window: BrowserWindow; id: string; revision: string; blockId?: string; collections: Set<string>; ready: Promise<void>
  }>()
  let stopReminders = startReminders(session.workspace)

  async function loadWindow(target: BrowserWindow, query: Record<string, string> = {}) {
    if (process.env.ELECTRON_RENDERER_URL) {
      const url = new URL(process.env.ELECTRON_RENDERER_URL)
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
      await target.loadURL(url.href)
    } else await target.loadFile(path.join(__dirname, '../renderer/index.html'), { query })
  }

  let askingToClose: { token: string; timer: ReturnType<typeof setTimeout> } | undefined
  let disposal: Promise<void> | undefined

  const unregister = registerIpc(window.webContents, () => {
    if (session.busy) throw new BackendError('BUSY', '正在切换工作区')
    return services(session.workspace, window, {
      'workspace:init': () => ({ root: session.workspace.root, unavailableRoot: session.unavailableRoot }),
      'workspace:recent': () => session.recent(),
      'workspace:close-ready': ({ token, saved }) => {
        if (askingToClose?.token !== token) throw new BackendError('CONFLICT', '关闭请求已失效')
        clearTimeout(askingToClose.timer)
        askingToClose = undefined
        if (saved) setImmediate(() => { void dispose().catch(console.error) })
        return null
      },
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
          if (existing.revision !== note.revision || existing.blockId !== blockId) {
            existing.revision = note.revision
            existing.blockId = blockId
            existing.ready = existing.ready.then(async () => {
              existing.collections = collections
              await loadWindow(existing.window, query)
            }).catch(error => {
              if (!existing.window.isDestroyed()) existing.window.destroy()
              throw error
            })
          }
          await existing.ready
          if (visible) focusWindow(existing.window)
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
        const entry = { window: preview, id, collections, revision: note.revision, blockId, ready: Promise.resolve() }
        previews.set(contentsId, entry)
        preview.on('closed', () => previews.delete(contentsId))
        preview.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
        preview.webContents.on('will-navigate', event => event.preventDefault())
        entry.ready = loadWindow(preview, query)
        try { await entry.ready; if (visible) focusWindow(preview) }
        catch (error) { if (!preview.isDestroyed()) preview.destroy(); throw error }
        return null
      },
      'doc:open-main': async ({ id, blockId }) => {
        await session.workspace.run(() => session.workspace.read(id))
        if (visible) focusWindow(window)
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
  function dispose() {
    return disposal ??= (async () => {
      if (askingToClose) clearTimeout(askingToClose.timer)
      askingToClose = undefined
      stopReminders()
      unregister()
      for (const preview of previews.values()) preview.window.destroy()
      await saveWindowState(userData, window).catch(error => console.error('保存主窗口布局失败', error))
      try { await session.workspace.close() }
      finally { if (!window.isDestroyed()) window.destroy() }
    })()
  }

  function requestClose() {
    if (askingToClose || disposal || session.busy) return
    if (window.webContents.isCrashed()) { void dispose().catch(console.error); return }
    const token = randomUUID()
    const timer = setTimeout(() => {
      if (askingToClose?.token !== token || window.isDestroyed()) return
      askingToClose = undefined
      if (!visible) return
      void dialog.showMessageBox(window, {
        type: 'warning', message: '保存未确认，工作区仍然打开。',
        detail: '可以返回检查笔记，也可以放弃尚未保存的修改并关闭。',
        buttons: ['返回', '放弃修改并关闭'], defaultId: 0, cancelId: 0
      }).then(result => { if (result.response === 1) void dispose().catch(console.error) })
    }, 15000)
    askingToClose = { token, timer }
    window.webContents.send(prepareCloseChannel, token)
  }

  window.on('close', event => {
    if (disposal) return
    event.preventDefault()
    requestClose()
  })
  if (visible) {
    const beforeQuit = (event: Electron.Event) => {
      if (disposal || window.isDestroyed()) return
      event.preventDefault()
      requestClose()
    }
    app.on('before-quit', beforeQuit)
    window.once('closed', () => app.off('before-quit', beforeQuit))
  }
  await loadWindow(window)
  if (visible) {
    if (placement.maximized) window.maximize()
    window.show()
    const onSecondInstance = () => { if (!disposal) focusWindow(window) }
    app.on('second-instance', onSecondInstance)
    window.once('closed', () => app.off('second-instance', onSecondInstance))
  }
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
