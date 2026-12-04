import { createServer } from 'node:net'
import { BackendError, digest } from './files'

// The Windows kernel releases the pipe when the Electron process exits or crashes.
export async function lockWorkspace(root: string): Promise<() => Promise<void>> {
  if (process.platform !== 'win32') return async () => {}
  const name = '\\\\.\\pipe\\weiyi-workspace-' + digest(root.toLowerCase())
  const server = createServer(socket => socket.destroy())
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(name, resolve)
  }).catch(error => {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'EADDRINUSE') {
      throw new BackendError('WORKSPACE_LOCKED', '此工作区已由另一个窗口或进程打开')
    }
    throw error
  })
  return () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
}
