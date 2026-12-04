# Frontend (Vue 3 Renderer) Rules

适用于 `src/renderer/`。同时遵守 [全局规则](../../RULES.md)。架构、布局与交互要点见 [前端文档](../../docs/项目前端文档.md)。

## Component & State Separation (Critical for Later UI Redesign)

1. **Single-Direction Data Flow**: `View / Component -> Pinia Store -> src/renderer/src/api/ -> window.electronAPI`.
2. **No Direct IPC in Components**: `.vue` files MUST NEVER call `window.electronAPI` directly. Always go through `src/renderer/src/api/` via a Pinia store.
3. **No Node/Electron Imports**: `src/renderer/` MUST NEVER import `electron`, `better-sqlite3`, `fs`, `path`, or `node:*` modules.
4. **Dumb Components, Smart Stores**: Keep `.vue` components thin (read store state, render basic HTML, dispatch actions/events). Data fetching, caching, filtering, debounced saving, elapsed-day calculations, and domain mutations MUST live in `stores/` or `composables/`.
5. **Headless-First Styling (Phase 0–4 Wireframe Discipline)**:
   - Use ONLY basic Tailwind layout, spacing, and border classes (`flex`, `grid`, `p-2`, `gap-2`, `border`, `border-gray-300`, `bg-white`, `bg-gray-50`, `text-sm`, etc.).
   - NEVER write complex custom `<style scoped>` visual decorations, gradients, shadows, transitions/animations, dark mode styling, or hardcoded hex colors during Phase 0–4.
   - NEVER install heavy opinionated UI libraries (Element Plus, Ant Design, Naive UI) so Phase 5 visual redesign has zero CSS override friction.

## Vue 3 & TypeScript Conventions

6. **Strict TypeScript**: `strict: true` is mandatory. NEVER use `any`; use `unknown` and strict type annotations.
7. **Script Setup Only**: Every `.vue` component MUST use `<script setup lang="ts">` with strictly typed `defineProps<Props>()` and `defineEmits<Emits>()`.
8. **Immutable Props**: Never mutate props directly. Emit events up or invoke store actions.

## Editor & Data Hygiene

9. **Relative Asset Paths Only**: Markdown source MUST ALWAYS store relative asset paths (`assets/xxx.png`, `assets/xxx.mp4`), NEVER `http://127.0.0.1:<port>/...` URLs. Resolve the local HTTP media URL strictly at render time inside custom TipTap NodeViews via `resolveMediaUrl`.
10. **Preserve Metadata & Markers**: Editor serialization MUST preserve YAML frontmatter, trailing `^blockId`, `@due(YYYY-MM-DD)`, `@schedule(start,end)`, `@priority(0-3)`, `[[WikiLink]]`, `((BlockRef))`, and `{{day:id}}` badges. Never parse link/badge markers inside fenced code blocks or inline code.
11. **Flush Before Navigation / Close**: Switching active documents, switching top-level views, or closing the window MUST flush any pending debounced save (`editorStore.flush()`) before loading the new document or unloading.

## Lifecycle & Date Consistency

12. **Reactive Cleanup**: Any `setInterval`, `window.addEventListener`, FullCalendar `Draggable`, TipTap `Editor` instance, or `window.electronAPI.onFileChanged` listener MUST be cleaned up in `onUnmounted` or `onBeforeUnmount`.
13. **Date Display Consistency**: Always use the shared pure functions in `src/shared/utils/dates.ts` and `src/shared/utils/milestone.ts` to calculate count-up days and YMD durations; never write ad-hoc `new Date()` subtraction inside Vue templates.
