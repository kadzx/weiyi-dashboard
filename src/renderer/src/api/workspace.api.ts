import { callApi } from './ipc'

export const workspaceApi = {
  backup: () => callApi('workspace:backup', undefined),
  restoreBackup: () => callApi('workspace:restore-backup', undefined),
  check: () => callApi('workspace:check', undefined),
  reindex: () => callApi('workspace:reindex', undefined),
  importFolder: (folder: string) => callApi('markdown:import-folder', { folder }),
  exportFolder: (folder: string) => callApi('markdown:export-folder', { folder }),
  dailyTemplate: () => callApi('daily:template', undefined),
  saveDailyTemplate: (body: string) => callApi('daily:save-template', { body }),
  carryDaily: (date: string) => callApi('daily:carry', { date }),
  recent: () => callApi('workspace:recent', undefined),
  switchFolder: (recent?: string) => callApi('workspace:switch', { recent }),
  createFolder: (parent: string, name: string) => callApi('folder:create', { parent, name }),
  moveFolder: (path: string, parent: string, name: string) => callApi('folder:move', { path, parent, name }),
  deleteFolder: (path: string, expectedCount: number) => callApi('folder:delete', { path, expectedCount }),
  moveNote: (id: string, folder: string) => callApi('doc:move', { id, folder }),
  trash: () => callApi('trash:list', undefined),
  restore: (key: string) => callApi('trash:restore', { key })
}
