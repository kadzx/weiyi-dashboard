import type { ArchiveInput, MentionInput, OrganizerAction } from '../../../shared/organizer'
import { callApi } from './ipc'

export const organizerApi = {
  state: () => callApi('organizer:get', undefined),
  change: (action: OrganizerAction) => callApi('organizer:change', action),
  rows: (id: string) => callApi('organizer:collection', { id }),
  archive: (input: ArchiveInput) => callApi('organizer:archive', input),
  mentions: (id: string) => callApi('organizer:mentions', { id }),
  graph: (id: string) => callApi('organizer:graph', { id }),
  linkMention: (input: MentionInput) => callApi('organizer:link-mention', input)
}
