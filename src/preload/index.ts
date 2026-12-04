import { contextBridge, ipcRenderer } from 'electron'
import { fileChangedChannel, openNoteChannel, requests, type DesktopApi, type OpenNoteTarget } from '../shared/ipc-channels'

const api: DesktopApi = {
  invoke: (channel, payload) => {
    if (!Object.hasOwn(requests, channel)) return Promise.resolve({
      ok: false, error: { code: 'FORBIDDEN', message: 'IPC 通道不在允许列表中' }
    })
    return ipcRenderer.invoke(channel, payload)
  },
  onFileChanged: listener => {
    const callback = (_event: Electron.IpcRendererEvent, path: string) => listener(path)
    ipcRenderer.on(fileChangedChannel, callback)
    return () => ipcRenderer.removeListener(fileChangedChannel, callback)
  },
  onOpenNote: listener => {
    const callback = (_event: Electron.IpcRendererEvent, target: OpenNoteTarget) => listener(target)
    ipcRenderer.on(openNoteChannel, callback)
    return () => ipcRenderer.removeListener(openNoteChannel, callback)
  }
}
contextBridge.exposeInMainWorld('electronAPI', api)
