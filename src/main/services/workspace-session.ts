import { dialog, type BrowserWindow } from 'electron'
import { readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { atomicWrite, BackendError, isMissing } from '../storage/files'
import { Workspace } from './workspace'

const settingsSchema = z.object({ active: z.string(), recent: z.array(z.string()) })
type Settings = z.infer<typeof settingsSchema>

export class WorkspaceSession {
  private switching = false

  private constructor(
    public workspace: Workspace,
    private settings: Settings,
    private readonly filename: string,
    private readonly onChange: (relative: string) => void,
    private pendingUnavailableRoot?: string
  ) {}

  static async open(filename: string, defaultRoot: string, override: string | undefined,
    onChange: (relative: string) => void) {
    let settings: Settings = { active: defaultRoot, recent: [] }
    try {
      settings = settingsSchema.parse(JSON.parse(await readFile(filename, 'utf8')))
    } catch (error) {
      if (!isMissing(error)) console.error('无法读取工作区设置', error)
    }
    const preferred = override ? path.resolve(override) : settings.active
    let unavailableRoot: string | undefined
    const selected = override ? preferred : await realpath(preferred).catch(error => {
      if (isMissing(error)) {
        if (preferred !== defaultRoot) unavailableRoot = preferred
        return defaultRoot
      }
      throw error
    })
    const workspace = await Workspace.open(selected, onChange)
    return new WorkspaceSession(workspace, settings, filename, onChange, unavailableRoot)
  }

  get busy() { return this.switching }
  get unavailableRoot() { return this.pendingUnavailableRoot }
  recent() {
    const unavailable = this.pendingUnavailableRoot ? [this.pendingUnavailableRoot] : []
    return [...new Set([this.workspace.root, ...unavailable, ...this.settings.recent])]
  }

  async select(window: BrowserWindow, recent: string | undefined, beforeSwap: () => void) {
    if (this.switching) throw new BackendError('BUSY', '正在切换工作区')
    this.switching = true
    try {
      let selected = recent
      if (selected !== undefined) {
        if (!this.recent().includes(selected)) throw new BackendError('FORBIDDEN', '该目录不在最近工作区列表中')
      } else {
        const result = await dialog.showOpenDialog(window, {
          title: '选择工作区文件夹', defaultPath: this.workspace.root,
          properties: ['openDirectory', 'createDirectory']
        })
        if (result.canceled) return null
        selected = result.filePaths[0]
      }
      const root = await realpath(selected).catch(error => {
        if (isMissing(error)) throw new BackendError('NOT_FOUND', '文件夹已不存在，请重新选择')
        throw error
      })
      const sameRoot = process.platform === 'win32'
        ? root.toLowerCase() === this.workspace.root.toLowerCase()
        : root === this.workspace.root
      if (sameRoot) return null
      const next = await Workspace.open(root, () => {})
      try {
        const settings = {
          active: next.root,
          recent: [...new Set([next.root, ...this.recent()])].slice(0, 8)
        }
        await atomicWrite(this.filename, JSON.stringify(settings, null, 2))
        this.settings = settings
      } catch (error) {
        await next.close()
        throw error
      }
      beforeSwap()
      const previous = this.workspace
      this.workspace = next
      this.pendingUnavailableRoot = undefined
      next.setOnChange(this.onChange)
      await previous.close().catch(console.error)
      return { root: next.root }
    } finally {
      this.switching = false
    }
  }
}
