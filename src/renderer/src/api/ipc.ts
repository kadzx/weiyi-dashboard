import type { Channel, Input, OpenNoteTarget, Responses } from '../../../shared/ipc-channels'

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export async function callApi<C extends Channel>(
  channel: C,
  payload: Input<C>
): Promise<Responses[C]> {
  const reply = await window.electronAPI.invoke(channel, payload)
  if (!reply.ok) {
    throw new ApiError(reply.error.code, reply.error.message)
  }
  return reply.data
}

export function onPrepareClose(listener: (token: string) => void): () => void {
  return window.electronAPI.onPrepareClose(listener)
}

export function onOpenNote(listener: (target: OpenNoteTarget) => void): () => void {
  return window.electronAPI.onOpenNote(listener)
}

export function onWorkspaceFileChanged(listener: (relPath: string) => void): () => void {
  return window.electronAPI.onFileChanged(listener)
}
