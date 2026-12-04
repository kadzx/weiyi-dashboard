import { randomUUID } from 'node:crypto'
import { readdir, rm, stat } from 'node:fs/promises'
import type { HistoryEntry } from '../../shared/ipc-channels'
import { encodeDocument } from './document-format'
import { atomicWrite, isMissing, safePath, timestamp } from './files'

const folder = 'history/snapshots'
const limit = 5
const snapshotName = /^(\d{14})-(\d{14}-[a-z0-9]{7})-(?:(\d{13})-)?[a-f0-9-]{36}\.json$/

interface Snapshot extends HistoryEntry {
  id: string
  savedAt?: number
}

async function entries(root: string, id?: string) {
  const directory = await safePath(root, folder)
  const files = await readdir(directory, { withFileTypes: true })
  return files.flatMap<Snapshot>(entry => {
    const match = entry.isFile() ? snapshotName.exec(entry.name) : null
    if (!match || (id && match[2] !== id)) return []
    return [{ key: entry.name, timestamp: match[1], id: match[2], savedAt: match[3] ? Number(match[3]) : undefined }]
  })
}

async function newestFirst(root: string, versions: Snapshot[]) {
  const counts = new Map<string, number>()
  for (const { timestamp } of versions) counts.set(timestamp, (counts.get(timestamp) ?? 0) + 1)

  // Older filenames only recorded whole seconds. Use file times to order
  // legacy snapshots that share a second with another version.
  const dated = await Promise.all(versions.map(async version => {
    if (version.savedAt !== undefined || counts.get(version.timestamp) === 1) return version
    try {
      const file = await stat(await safePath(root, folder + '/' + version.key))
      return { ...version, savedAt: file.mtimeMs }
    } catch (error) {
      if (!isMissing(error)) throw error
      return null
    }
  }))

  return dated.filter(version => version !== null).sort((a, b) =>
    b.timestamp.localeCompare(a.timestamp) || (b.savedAt ?? 0) - (a.savedAt ?? 0) || b.key.localeCompare(a.key)
  )
}

export async function writeNoteSnapshot(root: string, id: string, source: string) {
  const now = new Date()
  const name = timestamp(now) + '-' + id + '-' + now.getTime() + '-' + randomUUID() + '.json'
  const file = await safePath(root, folder + '/' + name)
  await atomicWrite(file, JSON.stringify(encodeDocument(id, source)))
  return file
}

export async function recentNoteSnapshots(root: string, id: string): Promise<HistoryEntry[]> {
  const versions = await newestFirst(root, await entries(root, id))
  return versions.slice(0, limit).map(({ key, timestamp }) => ({ key, timestamp }))
}

export async function trimNoteSnapshots(root: string, id?: string) {
  const byNote = new Map<string, Snapshot[]>()
  for (const version of await entries(root, id)) {
    const versions = byNote.get(version.id)
    if (versions) versions.push(version)
    else byNote.set(version.id, [version])
  }

  for (const versions of byNote.values()) {
    if (versions.length <= limit) continue
    const sorted = await newestFirst(root, versions)
    for (const expired of sorted.slice(limit)) {
      await rm(await safePath(root, folder + '/' + expired.key), { force: true })
    }
  }
}
