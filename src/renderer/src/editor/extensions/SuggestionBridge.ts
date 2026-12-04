import { reactive } from 'vue'
import type { BlockCandidate } from '../../../../shared/ipc-channels'
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion'

export type SuggestionKind = 'wiki' | 'block' | 'milestone' | 'slash'

export function allowNoteSuggestion({ state }: { state: import('@tiptap/pm/state').EditorState }) {
  const { $from } = state.selection
  const marks = state.storedMarks ?? $from.marks()
  return !$from.parent.type.spec.code && !marks.some(mark => mark.type.spec.code)
}

export interface SuggestionOption {
  id: string
  label: string
  subtitle?: string
  icon?: string
  payload: string
  candidate?: BlockCandidate
}

export interface SuggestionPopupState {
  active: boolean
  kind: SuggestionKind
  query: string
  items: SuggestionOption[]
  selectedIndex: number
  rect: { top: number; bottom: number; left: number } | null
  choose: ((index: number) => void) | null
  close: () => void
}

export function createSuggestionState(): SuggestionPopupState {
  return reactive<SuggestionPopupState>({
    active: false,
    kind: 'wiki',
    query: '',
    items: [],
    selectedIndex: 0,
    rect: null,
    choose: null,
    close() {
      this.active = false
      this.items = []
      this.selectedIndex = 0
      this.rect = null
      this.choose = null
    }
  })
}

export function createSuggestionRenderer<T extends SuggestionOption>(
  state: SuggestionPopupState,
  kind: SuggestionKind
) {
  return () => {
    let currentProps: SuggestionProps<T> | null = null
    let dismissedAt: number | null = null

    const sync = (props: SuggestionProps<T>) => {
      if (dismissedAt === props.range.from) return
      if (currentProps?.query !== props.query) state.selectedIndex = 0
      currentProps = props
      const rect = props.clientRect?.()
      state.active = true
      state.kind = kind
      state.query = props.query
      state.items = props.items
      state.selectedIndex = Math.min(state.selectedIndex, Math.max(0, props.items.length - 1))
      state.rect = rect ? { top: rect.top, bottom: rect.bottom, left: rect.left } : state.rect
      state.choose = (index: number) => {
        const item = currentProps?.items[index]
        if (item && currentProps) {
          currentProps.command(item)
        }
      }
    }

    return {
      onStart: (props: SuggestionProps<T>) => {
        state.selectedIndex = 0
        sync(props)
      },
      onUpdate: (props: SuggestionProps<T>) => {
        sync(props)
      },
      onKeyDown: (props: SuggestionKeyDownProps): boolean => {
        if (!state.active || state.kind !== kind || props.event.isComposing) return false
        if (props.event.key === 'Escape') {
          dismissedAt = currentProps?.range.from ?? null
          state.close()
          return true
        }
        if (state.items.length === 0) return false
        if (props.event.key === 'ArrowDown') {
          state.selectedIndex = (state.selectedIndex + 1) % state.items.length
          return true
        }
        if (props.event.key === 'ArrowUp') {
          state.selectedIndex =
            (state.selectedIndex - 1 + state.items.length) % state.items.length
          return true
        }
        if (props.event.key === 'Enter' || props.event.key === 'Tab') {
          state.choose?.(state.selectedIndex)
          return true
        }
        return false
      },
      onExit: () => {
        currentProps = null
        dismissedAt = null
        if (state.kind === kind) state.close()
      }
    }
  }
}
