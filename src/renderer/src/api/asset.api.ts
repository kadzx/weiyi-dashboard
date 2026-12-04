import { callApi } from './ipc'

export const assetApi = {
  importBuffer: (name: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> =>
    callApi('asset:import-buffer', { name, bytes }),
  importFile: (): Promise<string | null> => callApi('asset:import-file', undefined)
}
