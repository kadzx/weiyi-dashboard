import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

export class BackendError extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}

export function digest(content: string | Uint8Array) {
  return createHash('sha256').update(content).digest('hex')
}

export function timestamp(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return date.getFullYear().toString() +
    [date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join('')
}

export function newId() {
  return timestamp() + '-' + randomBytes(6).toString('hex').slice(0, 7)
}

export function isMissing(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

export function checkName(name: string) {
  if (!name || name === '.' || name === '..' || /[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(name) ||
      /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)) {
    throw new BackendError('INVALID_PATH', '文件名或目录名无效')
  }
  return name
}

export async function safePath(root: string, relative: string) {
  const parts = relative.split('/')
  parts.forEach(checkName)
  const resolved = path.resolve(root, ...parts)
  const boundary = path.relative(root, resolved)
  if (!boundary || boundary === '..' || boundary.startsWith('..' + path.sep) || path.isAbsolute(boundary)) {
    throw new BackendError('INVALID_PATH', '路径超出工作区')
  }
  let current = root
  for (const part of parts) {
    current = path.join(current, part)
    try {
      if ((await lstat(current)).isSymbolicLink()) {
        throw new BackendError('INVALID_PATH', '工作区路径经过符号链接')
      }
    } catch (error) {
      if (!isMissing(error)) throw error
      break
    }
  }
  return resolved
}

export async function atomicWrite(target: string, body: string | Uint8Array) {
  await mkdir(path.dirname(target), { recursive: true })
  const temporary = target + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, body, { flag: 'wx', flush: true })
    await rename(temporary, target)
  } finally {
    await rm(temporary, { force: true })
  }
}

export async function* markdownFiles(root: string, folder: string): AsyncGenerator<string> {
  for (const entry of await readdir(await safePath(root, folder), { withFileTypes: true })) {
    const relative = folder + '/' + entry.name
    if (entry.isDirectory()) yield* markdownFiles(root, relative)
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) yield relative
  }
}
