import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, lstat, mkdir, readFile, readdir, realpath, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { atomicWrite, BackendError, checkName, isMissing, safePath, timestamp } from './files'

const marker = 'weiyi-backup.json'
const entriesSchema = z.array(z.object({ file: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }))
const persistent = ['data/weiyi-store', 'data/assets', 'data/events.json', 'data/milestones.json',
  'data/daily-template.md', 'data/organizer.json', 'history'] as const

export async function hashFile(file: string) {
  const hash = createHash('sha256')
  for await (const part of createReadStream(file)) hash.update(part)
  return hash.digest('hex')
}

export async function* walkFiles(root: string, relative: string): AsyncGenerator<string> {
  const full = await safePath(root, relative)
  const info = await lstat(full).catch(error => { if (!isMissing(error)) throw error })
  if (!info) return
  if (info.isFile()) { yield relative; return }
  if (info.isDirectory()) {
    for (const entry of await readdir(full, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory() || entry.isFile()) yield* walkFiles(root, relative + '/' + checkName(entry.name))
    }
  }
}

export async function publishDirectory(parent: string, label: string, action: (root: string) => Promise<void>) {
  const base = await realpath(parent)
  const suffix = timestamp() + '-' + randomUUID().slice(0, 8)
  const staging = await safePath(base, '.weiyi-staging-' + suffix)
  const target = await safePath(base, checkName(label) + '-' + suffix)
  await mkdir(staging)
  try { await action(staging); await rename(staging, target); return target }
  catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(console.error)
    throw error
  }
}

async function copyRelative(source: string, relative: string, target: string) {
  const original = await safePath(source, relative)
  const destination = await safePath(target, relative)
  await mkdir(path.dirname(destination), { recursive: true })
  await copyFile(original, destination)
  return hashFile(destination)
}

export async function requireOutside(root: string, directory: string) {
  const relative = path.relative(root, await realpath(directory))
  if (relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))) {
    throw new BackendError('INVALID_PATH', '请选择工作区以外的保存目录')
  }
}

export async function backupWorkspace(root: string, parent: string) {
  await requireOutside(root, parent)
  return publishDirectory(parent, 'Weiyi备份', async target => {
    const entries: z.infer<typeof entriesSchema> = []
    for (const prefix of persistent) {
      for await (const file of walkFiles(root, prefix)) {
        if (file.endsWith('.tmp')) continue
        entries.push({ file, sha256: await copyRelative(root, file, target) })
      }
    }
    if (!entries.some(entry => entry.file === 'data/weiyi-store/catalog.json')) {
      throw new BackendError('INVALID_DATA', '没有找到工作区清单')
    }
    await atomicWrite(await safePath(target, marker), JSON.stringify({ version: 1, entries }, null, 2))
  })
}

export async function restoreBackup(source: string, parent: string) {
  const root = await realpath(source)
  const data = z.object({ version: z.literal(1), entries: entriesSchema }).parse(
    JSON.parse(await readFile(await safePath(root, marker), 'utf8')))
  const files = new Set<string>()
  for (const { file } of data.entries) {
    const canonical = process.platform === 'win32' ? file.toLowerCase() : file
    if (files.has(canonical) || !persistent.some(prefix => file === prefix || file.startsWith(prefix + '/'))) {
      throw new BackendError('INVALID_DATA', '备份清单包含重复或无效路径')
    }
    files.add(canonical)
  }
  if (!files.has('data/weiyi-store/catalog.json')) throw new BackendError('INVALID_DATA', '备份中缺少工作区清单')
  return publishDirectory(parent, 'Weiyi恢复', async target => {
    for (const entry of data.entries) {
      const actual = await copyRelative(root, entry.file, target)
      if (actual !== entry.sha256) throw new BackendError('INVALID_DATA', '备份文件校验失败：' + entry.file)
    }
  })
}
