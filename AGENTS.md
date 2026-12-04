# Global Project Rules

Always follow the project specifications and rules in [RULES.md](RULES.md), [src/main/RULES.md](src/main/RULES.md), and [src/renderer/RULES.md](src/renderer/RULES.md).

## Architecture & Source of Truth
1. **Local Files First**: Versioned document records and the directory catalog under `<WorkspaceRoot>/data/weiyi-store/`, plus `events.json`, `milestones.json` and assets, are the source of truth. Markdown is the editor interchange, import and export format. Existing Markdown files are retained after one-time migration. `.index/workspace.db` (SQLite) is strictly a derived cache/index and MUST be rebuildable from scratch at any time.
2. **Strict Layer Isolation**:
   - `src/shared/` MUST NEVER import Electron, Node.js built-ins (`fs`, `path`), or Browser/Vue APIs.
   - `src/renderer/` MUST NEVER import `fs`, `path`, `better-sqlite3`, `node:*`, or `electron`. All system capabilities MUST go through `window.electronAPI` defined in `src/preload/`.
3. **IPC Contract First**: Before implementing any new feature, define its channel name, request payload type, and response type in `src/shared/ipc-channels.ts`.
4. **No Silent Failures**: All IPC handlers MUST return a unified response envelope `{ ok: true, data: T } | { ok: false, error: { code: string, message: string } }`.

## Date & Time Rules
5. **Local Date String Standard**: Pure calendar dates (Daily Notes, Milestone start dates, due dates) MUST be stored as `YYYY-MM-DD` strings in local time, NEVER as UTC ISO timestamps. Event timestamps use Unix milliseconds.
6. **Count-up Calculation**: Natural count-up days MUST be computed by comparing local calendar dates via `src/shared/utils/dates.ts` and `src/shared/utils/milestone.ts`. Formula: `diffDays + (includeStartDay ? 1 : 0)`.
7. **ID Generation Standard**: All document IDs, block IDs, and entity IDs MUST follow `YYYYMMDDHHmmss-xxxxxxx` (14-digit local timestamp + 7 lowercase alphanumeric chars).

## MVP Discipline & TypeScript Strictness
8. **Ugly MVP First (Phase 0–4)**: Do NOT spend time on animations, dark mode, shadows, custom scrollbars, or complex visual polish during Phase 0–4. Keep UI strictly functional with basic borders and semantic layout.
9. **TypeScript Strictness**: `strict: true` is mandatory. NEVER use `any`; use `unknown` + `zod` validation.
