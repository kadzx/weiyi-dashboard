import type { Block, DocumentInfo, DocumentTree, Link, Note } from '../../../shared/ipc-channels'
import { callApi } from './ipc'

export const docApi = {
  importMarkdown: (folder: string) => callApi('doc:import-markdown', { folder }),
  exportMarkdown: (id: string) => callApi('doc:export-markdown', { id }),
  preview: (id: string, blockId?: string) => callApi('doc:preview', { id, blockId }),
  blockCandidates: (query: string) => callApi('block:candidates', { query }),
  bindBlock: (docId: string, line: number, revision: string) => callApi('block:bind', { docId, line, revision }),
  openInMain: (id: string, blockId?: string) => callApi('doc:open-main', { id, blockId }),
  initWorkspace: (): Promise<{ root: string }> => callApi('workspace:init', undefined),
  getSqliteVersion: (): Promise<string> => callApi('workspace:sqlite-version', undefined),
  getTree: (): Promise<DocumentTree> => callApi('workspace:get-tree', undefined),
  getMediaUrl: (): Promise<string> => callApi('workspace:get-media-url', undefined),
  read: (id: string): Promise<Note> => callApi('doc:read', { id }),
  save: (id: string, content: string, revision: string): Promise<Note> =>
    callApi('doc:save', { id, content, revision }),
  create: (params: { title: string; folder?: string; dailyDate?: string }): Promise<Note> =>
    callApi('doc:create', params),
  remove: (id: string): Promise<null> => callApi('doc:delete', { id }),
  rename: (id: string, title: string): Promise<Note> => callApi('doc:rename', { id, title }),
  getBacklinks: (id: string, kind: 'doc' | 'block' = 'doc'): Promise<Link[]> =>
    callApi('link:get-backlinks', { id, kind }),
  searchDocs: (query: string): Promise<DocumentInfo[]> => callApi('search:query', { query }),
  searchBlocks: (query: string): Promise<Block[]> => callApi('search:blocks', { query })
}
