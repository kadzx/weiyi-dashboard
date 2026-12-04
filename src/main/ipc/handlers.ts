import { ipcMain, type WebContents } from 'electron'
import { requests, type Channel, type Reply, type Responses, type Validated } from '../../shared/ipc-channels'
import { BackendError, isMissing } from '../storage/files'

export type Handlers = { [C in Channel]: (payload: Validated<C>) => Responses[C] | Promise<Responses[C]> }

export function registerIpc(
  allowed: WebContents,
  getHandlers: () => Handlers,
  allowPreview?: (sender: WebContents, channel: Channel, payload: unknown) => boolean
) {
  function register<C extends Channel>(channel: C) {
    ipcMain.handle(channel, async (event, payload: unknown): Promise<Reply<Responses[C]>> => {
      if (event.senderFrame !== event.sender.mainFrame ||
          (event.sender !== allowed && !allowPreview?.(event.sender, channel, payload))) {
        return { ok: false, error: { code: 'FORBIDDEN', message: '请求来源无效' } }
      }
      const result = requests[channel].safeParse(payload)
      if (!result.success) {
        return { ok: false, error: { code: 'INVALID_INPUT', message: result.error.issues[0].message } }
      }
      try {
        return { ok: true, data: await getHandlers()[channel](result.data as Validated<C>) }
      } catch (error) {
        if (error instanceof BackendError) return { ok: false, error: { code: error.code, message: error.message } }
        if (isMissing(error)) return { ok: false, error: { code: 'NOT_FOUND', message: '源文件不存在' } }
        console.error(channel, error)
        return { ok: false, error: { code: 'INTERNAL_ERROR', message: '本地操作失败' } }
      }
    })
  }
  const channels = Object.keys(requests) as Channel[]
  channels.forEach(register)
  return () => channels.forEach(channel => ipcMain.removeHandler(channel))
}
