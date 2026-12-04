import { dialog, type BrowserWindow } from 'electron'
import path from 'node:path'
import type { Handlers } from '../ipc/handlers'
import type { Workspace } from './workspace'
import { Organizer } from './organizer'
import { backupWorkspace, restoreBackup } from '../storage/workspace-bundle'

export type WindowActions = Pick<Handlers,
  'workspace:init' | 'workspace:recent' | 'workspace:switch' | 'workspace:close-ready' | 'doc:preview' | 'doc:open-main'>

export function services(workspace: Workspace, window: BrowserWindow, actions?: WindowActions): Handlers {
  const run = <T>(action: () => T | Promise<T>) => workspace.run(action)
  const directory = async (title: string) => {
    const result = await dialog.showOpenDialog(window, { title, properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : result.filePaths[0]
  }
  const organizer = new Organizer(workspace)
  return {
    'organizer:get': () => run(() => organizer.read()),
    'organizer:change': action => run(() => organizer.change(action)),
    'organizer:archive': input => run(() => organizer.archive(input)),
    'organizer:collection': ({ id }) => run(() => organizer.rows(id)),
    'organizer:mentions': ({ id }) => run(() => organizer.mentions(id)),
    'organizer:link-mention': input => run(() => organizer.convertMention(input)),
    'organizer:graph': ({ id }) => run(() => organizer.graph(id)),
    'workspace:backup': async () => {
      const destination = await directory('选择备份保存位置')
      return destination ? run(() => backupWorkspace(workspace.root, destination)) : null
    },
    'workspace:restore-backup': async () => {
      const source = await directory('选择 Weiyi 备份文件夹')
      if (!source) return null
      const destination = await directory('选择恢复后的新工作区存放位置')
      return destination ? restoreBackup(source, destination) : null
    },
    'workspace:check': () => run(() => workspace.check()),
    'workspace:reindex': () => run(() => workspace.reindex()),
    'history:list': ({ id }) => run(() => workspace.history(id)),
    'history:read': ({ id, key }) => run(() => workspace.readHistory(id, key)),
    'history:restore': ({ id, key, revision }) => run(() => workspace.restoreHistory(id, key, revision)),
    'markdown:import-folder': async ({ folder }) => {
      const source = await directory('选择包含 Markdown 和附件的目录')
      return source ? run(() => workspace.importMarkdownFolder(source, folder)) : null
    },
    'markdown:export-folder': async ({ folder }) => {
      const destination = await directory('选择 Markdown 导出位置')
      return destination ? run(() => workspace.exportMarkdownFolder(destination, folder)) : null
    },
    'daily:template': () => run(() => workspace.dailyTemplate()),
    'daily:save-template': ({ body }) => run(() => workspace.saveDailyTemplate(body)),
    'daily:carry': ({ date }) => run(() => workspace.carryDaily(date)),
    'block:candidates': ({ query }) => run(() => workspace.blockCandidates(query)),
    'block:bind': ({ docId, line, revision }) => run(() => workspace.bindReference(docId, line, revision)),
    'workspace:init': actions?.['workspace:init'] ?? (() => ({ root: workspace.root })),
    'workspace:close-ready': actions?.['workspace:close-ready'] ?? (() => null),
    'workspace:recent': actions?.['workspace:recent'] ?? (() => []),
    'workspace:switch': actions?.['workspace:switch'] ?? (() => null),
    'doc:preview': actions?.['doc:preview'] ?? (() => null),
    'doc:open-main': actions?.['doc:open-main'] ?? (() => null),
    'folder:create': ({ parent, name }) => run(() => workspace.createFolder(parent, name)),
    'folder:move': input => run(() => workspace.durable('移动目录', () => workspace.moveFolder(input.path, input.parent, input.name))),
    'folder:delete': input => run(() => workspace.deleteFolder(input.path, input.expectedCount)),
    'trash:list': () => run(() => workspace.trash()),
    'trash:restore': ({ key }) => run(() => workspace.restore(key)),
    'doc:move': ({ id, folder }) => run(() => workspace.moveNote(id, folder)),
    'doc:import-markdown': async ({ folder }) => {
      const result = await dialog.showOpenDialog(window, {
        title: '导入 Markdown', properties: ['openFile'],
        filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }]
      })
      return result.canceled ? null : run(() => workspace.importMarkdown(result.filePaths[0], folder))
    },
    'doc:export-markdown': async ({ id }) => {
      const note = await run(() => workspace.read(id))
      const result = await dialog.showSaveDialog(window, {
        title: '导出 Markdown', defaultPath: path.posix.basename(note.relPath),
        filters: [{ name: 'Markdown', extensions: ['md'] }]
      })
      const filename = result.filePath
      if (result.canceled || !filename) return false
      return run(() => workspace.exportMarkdown(id, filename))
    },
    'workspace:sqlite-version': () => run(() => workspace.db.version()),
    'workspace:get-tree': () => run(() => workspace.tree()),
    'workspace:get-media-url': () => workspace.mediaUrl(),
    'doc:read': ({ id }) => run(() => workspace.read(id)),
    'doc:create': input => run(() => workspace.create(input)),
    'doc:save': ({ id, content, revision }) => run(() => workspace.save(id, content, revision)),
    'doc:delete': ({ id }) => run(() => workspace.delete(id)),
    'doc:rename': ({ id, title }) => run(() => workspace.rename(id, title)),
    'link:get-backlinks': ({ id, kind }) => run(() => workspace.db.backlinks(kind, id)),
    'search:query': ({ query }) => run(() => workspace.db.search(query)),
    'search:blocks': ({ query }) => run(() => workspace.db.searchBlocks(query)),
    'asset:import-buffer': ({ name, bytes }) => run(() => workspace.importBuffer(name, bytes)),
    'asset:import-file': async () => {
      const result = await dialog.showOpenDialog(window, {
        properties: ['openFile'],
        filters: [{ name: '图片与视频', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'mp4', 'webm', 'mov', 'm4v'] }]
      })
      return result.canceled ? null : run(() => workspace.importFile(result.filePaths[0]))
    },
    'todo:list': ({ date, status }) => run(() => workspace.db.tasks(date, status)),
    'todo:toggle': ({ id, done }) => run(() => workspace.updateTask(id, { done })),
    'todo:options': input => run(() => workspace.updateTaskOptions(input)),
    'todo:create': input => run(() => workspace.createTask(input)),
    'todo:clear-schedule': ({ id }) => run(() => workspace.updateTask(id, { clearSchedule: true })),
    'todo:postpone-overdue': ({ date }) => run(() => workspace.postpone(date)),
    'todo:schedule': ({ id, startTime, endTime }) => run(() => workspace.updateTask(id, { startTime, endTime })),
    'event:list': ({ startTime, endTime }) => run(() => workspace.db.events(startTime, endTime)),
    'event:upsert': input => run(() => workspace.upsertEvent(input)),
    'event:delete': ({ id }) => run(() => workspace.deleteEvent(id)),
    'milestone:list': () => run(() => workspace.listMilestones()),
    'milestone:upsert': input => run(() => workspace.upsertMilestone(input)),
    'milestone:delete': ({ id }) => run(() => workspace.deleteMilestone(id)),
    'milestone:timeline': ({ id }) => run(() => workspace.timeline(id))
  }
}
