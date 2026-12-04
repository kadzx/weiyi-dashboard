import { callApi } from './ipc'
export const historyApi = {
  list: (id: string) => callApi('history:list', { id }),
  read: (id: string, key: string) => callApi('history:read', { id, key }),
  restore: (id: string, key: string, revision: string) => callApi('history:restore', { id, key, revision })
}
