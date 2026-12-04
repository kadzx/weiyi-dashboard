# Frontend (Vue 3 Renderer) Rules

Read and obey [RULES.md](RULES.md) and root [../../RULES.md](../../RULES.md) for all work under `src/renderer/`.

Key invariants:
- `.vue` files MUST NEVER call `window.electronAPI` directly; always go through `src/renderer/src/api/` via Pinia stores.
- Keep `.vue` components thin (`<script setup lang="ts">` with typed `defineProps<Props>()` and `defineEmits<Emits>()`). Business logic, debounced saves, filtering, and mutations live in `stores/` and `composables/`.
- MVP Wireframe-first styling only (`flex`, `grid`, `p-2`, `gap-2`, `border`, `border-gray-300`); NO heavy UI libraries (Element Plus / Ant Design / Naive UI), gradients, shadows, animations, or hardcoded hex colors.
- Markdown source MUST store relative asset paths (`assets/xxx`), NEVER `http://127.0.0.1:<port>/...` URLs; resolve HTTP URLs strictly at render time in TipTap NodeViews.
- Flush pending debounced saves before switching documents/views or closing the window; clean up all timers, listeners, TipTap editors, and FullCalendar `Draggable` instances in `onUnmounted` / `onBeforeUnmount`.
- Use `src/shared/utils/dates.ts` and `src/shared/utils/milestone.ts` for all count-up day and date calculations.
- `strict: true`, zero `any`, zero Node/Electron imports.
