# Weiyi Dashboard 项目交接

交接日期为 2026-12-04。Weiyi Dashboard 是 Windows 本地优先的双链笔记、待办、日历和纪念日应用。当前桌面应用可以启动和使用，后续以用户新提出的需求为准。

## 从哪里接手

- **从包含这份文档的提交接手。** 本机路径是 `D:\weiyi dashboard`，分支为 `main`。早期提交 `8805d6e` 只包含骨架。当前交接版本包含实现、配置、测试和文档。[GitHub 仓库](https://github.com/kadzx/weiyi-dashboard)
- Gemini 若在同一台电脑上运行，直接打开该目录。若换电脑或环境，从 GitHub 克隆后确认存在 `docs/GEMINI-HANDOFF.md`，其中第 1 行为项目交接标题。用户工作区由应用单独备份，依赖与产物可重新生成。
- 先读 [AGENTS.md](../AGENTS.md)、[全局规则](../RULES.md)、[主进程规则](../src/main/RULES.md) 和 [渲染进程规则](../src/renderer/RULES.md)。docs 中原始需求文档可用于回顾需求。现行存储和交互以最新 README、规则、IPC 契约与测试为准。

## 启动与验证

已验证的本机环境是 Windows、Node.js `26.13.1`、pnpm `12.23.0`。Electron 使用 `42.x`，具体依赖以 [package.json](../package.json) 和 [pnpm-lock.yaml](../pnpm-lock.yaml) 为准。仓库中也存在本地 `package-lock.json`，这套构建和测试走 pnpm。

```powershell
Set-Location 'D:\weiyi dashboard'
pnpm install --frozen-lockfile
pnpm dev
```

- `pnpm typecheck` 检查主进程和 Vue 类型。
- `pnpm test:frontend` 运行 Markdown 编解码与纪念日计算单元测试。
- `pnpm test` 构建应用并启动真实 Electron，运行后端与桌面端到端测试。测试使用临时工作区。可设置 `WEIYI_SMOKE_REPORT` 为报告文件路径，显式获取 `passed` 或失败堆栈。
- 安装阶段通过 `postinstall` 为 Electron 重建 `better-sqlite3`。若运行时出现原生模块 ABI 不匹配，在结束该项目的旧 Electron 进程后执行 `pnpm run postinstall`。Windows 下，运行中的 Electron 可能占用依赖安装要更新的文件。
- 开发验证可在启动前设置 `WEIYI_WORKSPACE` 指向专用测试目录。默认工作区位于 Electron 的 `userData/workspace`，最近和上次打开的工作区保存在同级的 `workspace-settings.json`。

## 当前功能

| 模块 | 已实现的行为 |
| --- | --- |
| 笔记与工作区 | 自选或初始化工作区，记住最近目录。普通笔记支持笔记本、一级子目录、笔记三层，支持移动、重命名、软删除及恢复。切换工作区前保存当前笔记。 |
| 文档与块引用 | `[[` 全工作区查文档，候选显示路径以区分同名。 `((` 搜索标题、普通段落和任务。默认点击引用在主窗口打开或复用标签，块引用定位并高亮。Alt+点击保留独立只读预览。 |
| 待办与日历 | 待办勾选、顺延和排期写进笔记。新建可选截止日和独立的开始、结束时间，也能保留为未排期。拖入日历先确认起止时间，拖动已有时间块保留时长。可修改或清除排期。 |
| 数据维护 | 单篇版本历史与恢复、带校验的工作区备份与恢复到新目录、工作区检查、索引重建、Markdown 单篇及带附件批量迁移。 |
| 日常与项目 | 今日页、快速收集箱、笔记置顶、笔记与段落收藏、智能清单及正文内嵌、未链接提及、局部关系图、项目表格和看板。包含日记模板、转入昨日未完成任务和纪念日。 |

## 数据与代码入口

| 位置 | 负责内容 |
| --- | --- |
| [src/shared/ipc-channels.ts](../src/shared/ipc-channels.ts) | IPC 通道、Zod 请求校验和响应类型。 |
| [src/main/index.ts](../src/main/index.ts)、[src/main/ipc/handlers.ts](../src/main/ipc/handlers.ts)、[src/preload/index.ts](../src/preload/index.ts) | Electron 生命周期、窗口、工作区切换、IPC 和预览权限。主窗口与只读预览的权限有区别。 |
| [src/main/services/workspace.ts](../src/main/services/workspace.ts)、[src/main/storage/document-store.ts](../src/main/storage/document-store.ts) | 笔记保存、修订冲突、目录、恢复、迁移与派生索引的编排。 |
| [src/main/storage/document-format.ts](../src/main/storage/document-format.ts)、[src/main/parser/markdown.ts](../src/main/parser/markdown.ts)、[src/main/db/index.ts](../src/main/db/index.ts) | JSON 文档记录、Markdown 任务和引用解析、SQLite 与 FTS5 索引。 |
| [src/main/services/organizer.ts](../src/main/services/organizer.ts)、[src/main/storage/workspace-bundle.ts](../src/main/storage/workspace-bundle.ts) | 收藏、置顶、收集箱、清单、项目与工作区备份。 |
| [src/renderer/src/stores/editor.store.ts](../src/renderer/src/stores/editor.store.ts)、[src/renderer/src/editor/markdownCodec.ts](../src/renderer/src/editor/markdownCodec.ts) | 标签导航、切换前保存、历史恢复、Markdown 与 TipTap 之间的转换。 |
| [src/renderer/src/stores/todo.store.ts](../src/renderer/src/stores/todo.store.ts)、[TodoCreateForm.vue](../src/renderer/src/components/todo/TodoCreateForm.vue)、[CalendarView.vue](../src/renderer/src/views/CalendarView.vue) | 前端待办状态、创建表单、日历排期与交互。 |
| [src/main/smoke.ts](../src/main/smoke.ts)、[src/main/smoke-desktop.ts](../src/main/smoke-desktop.ts) | 后端和桌面端到端回归测试。 |

持久化数据位于用户选择的工作区，和源码目录分开。备份、迁移或调试时重点区分以下路径。

- `data/weiyi-store/catalog.json` 保存目录、文档位置和回收站映射。 `data/weiyi-store/docs/<ID>.json` 保存版本化正文。笔记与块 ID 是反链、收藏和任务的稳定标识。
- `data/assets/`、`data/events.json`、`data/milestones.json`、`data/organizer.json`、日记模板及 `history/` 都有用户数据。 `.index/workspace.db` 可以重建。重建索引时保护源数据和目录清单。
- 原 `data/notebooks/` 和 `data/daily/` 中的 Markdown 是旧工作区迁移输入。迁移在临时目录写入并校验后激活 JSON，原文件保留为备份。Weiyi 使用独立格式，思源工作区通过 Markdown 导出后导入。
- 任务使用 `^块ID`，截止日可由日记日期或 `@due(YYYY-MM-DD)` 提供，排期是 `@schedule(开始毫秒,结束毫秒)`。纯日期按本地日历保存，起止时间用 Unix 毫秒。智能清单的 Markdown 标记是 `{{list:ID}}`，定义随整库备份传递。

## 最近修复与回归用例

- **历史恢复后的待办曾滞留在前端。** 正文和 SQLite 已恢复，但 UI 仍用旧任务列表。现在恢复动作统一刷新待办。回归验证旧任务、勾选状态和排期恢复，以及新版新增任务从「今日」和待办页消失。
- **待办曾在拖入日历时固定为一小时。** 创建与拖入现在都支持手工确认起止时间。回归用 37 分钟待办验证精确排期、日历显示和取消排期。
- **引用原来默认开预览窗口。** 最新需求是主窗口内的标签。回归验证跨笔记本定位、复用标签、块高亮，以及跳转前保存原笔记草稿。独立预览仍由 Alt+点击打开。
- 最新一轮 Windows 上的 `pnpm typecheck`、`pnpm test` 和前端单测均有通过记录。交接时已启动最新版。Chromium 在旧窗口与测试并行时曾输出缓存目录占用日志，测试报告仍返回 `passed`。

## 2026-12-04 补充验收

- 日记模板里如果带有已保存的块或待办 ID，原先复用到第二天时会与第一天冲突。现在新建日记时会生成独立的块 ID，并更新模板中的内部块引用。
- 关闭窗口时，主进程会等待渲染进程确认保存。保存冲突时窗口保持打开，外部文件和当前草稿都可核对。桌面测试覆盖立即关闭，以及文件被外部更新后尝试关闭。

## 接手建议

1. 开工前检查 `git status -sb`、当前提交和远端分支，留意交接后新增的本地改动。
2. 使用临时工作区复跑测试，再用真实 Windows 界面检查新建、拖动、跨午夜排期和标签快捷键。Windows 原生通知的实际弹窗仍值得人工验证。
3. 用户后续提出具体功能时，先检查当前实现和最近回归，尤其关注文件落盘与 SQLite、前端待办及标签状态是否一致。

## 可以直接发给 Gemini 的开场指令

> 请在 `D:\weiyi dashboard` 接手 Weiyi Dashboard。先读取 `docs/GEMINI-HANDOFF.md` 和根目录 `AGENTS.md`，用同一个本地工作树继续，或从 GitHub 克隆包含这份文档的版本。先核对 `git status -sb`，使用临时工作区跑 `pnpm typecheck` 和 `pnpm test`，然后按我接下来提出的需求继续开发。
