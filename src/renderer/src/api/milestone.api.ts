import type { DocumentInfo, Input, MilestoneSummary } from '../../../shared/ipc-channels'
import { callApi } from './ipc'

export const milestoneApi = {
  list: (): Promise<MilestoneSummary[]> => callApi('milestone:list', undefined),
  upsert: (input: Input<'milestone:upsert'>): Promise<MilestoneSummary> =>
    callApi('milestone:upsert', input),
  remove: (id: string): Promise<null> => callApi('milestone:delete', { id }),
  timeline: (id: string): Promise<DocumentInfo[]> => callApi('milestone:timeline', { id })
}
