import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { open } from 'node:fs/promises'
import { extname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { safePath } from '../storage/files'

const types: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4'
}
export const mimeType = (name: string) => types[extname(name).toLowerCase()]

function rangeOf(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match || (!match[1] && !match[2]) || size === 0) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) return null
  return { start, end }
}

export async function startMedia(data: string) {
  const prefix = '/' + randomUUID() + '/assets/'
  const server = createServer(async (req, res) => {
    try {
      if (!req.url?.startsWith(prefix)) { res.writeHead(404).end(); return }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end()
        return
      }
      const name = decodeURIComponent(req.url.slice(prefix.length))
      const type = mimeType(name)
      if (!type || /[/\\]/.test(name)) { res.writeHead(404).end(); return }
      const file = await open(await safePath(data, 'assets/' + name), 'r')
      try {
        const { size } = await file.stat()
        const range = req.headers.range ? rangeOf(req.headers.range, size) : undefined
        res.setHeader('Accept-Ranges', 'bytes')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Cache-Control', 'private, max-age=3600')
        if (range === null) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end(); return }
        res.setHeader('Content-Type', type)
        res.setHeader('Content-Length', range ? range.end - range.start + 1 : size)
        if (range) res.setHeader('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + size)
        res.writeHead(range ? 206 : 200)
        if (req.method === 'HEAD' || size === 0) res.end()
        else await pipeline(file.createReadStream({ ...range, autoClose: false }), res)
      } finally { await file.close() }
    } catch {
      if (!res.headersSent) res.writeHead(404).end()
      else res.destroy()
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('媒体服务未绑定 TCP 地址')
  return {
    url: 'http://127.0.0.1:' + address.port + prefix,
    close: () => { server.close(); server.closeAllConnections() }
  }
}
