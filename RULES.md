# 项目开发规则

适用于整个工程。主进程还须遵守 [后端规则](src/main/RULES.md)，渲染进程还须遵守 [前端规则](src/renderer/RULES.md)。需求和阶段验收见 [总项目文档](docs/总项目文档.md)。

## 数据与分层

- 工作区 `data/weiyi-store/` 下的版本化文档记录和目录清单、`events.json`、`milestones.json` 与附件是持久化源数据。Markdown 用于编辑接口、导入导出和旧工作区迁移。删除 `.index/workspace.db` 后必须能重建全部索引。
- 使用 pnpm、electron-vite 和 TypeScript 5.x。开启 `strict: true`，禁止 `any`。外部输入按 `unknown` 接收，用 Zod 校验后使用。
- `src/shared/` 只放跨进程类型、契约和纯函数，不依赖 Electron、Node.js、DOM 或 Vue。
- 渲染进程禁止直接导入 Electron、Node.js 和 better-sqlite3。系统能力由 preload 通过 contextBridge 按功能暴露给 `window.electronAPI`，不暴露通用 IPC 调用入口。
- 新增功能先在 `src/shared/ipc-channels.ts` 定义通道、入参和返回类型。请求统一返回 `{ ok: true, data: T } | { ok: false, error: { code: string, message: string } }`，禁止静默吞错。

## 日期与标识

- 日记日期、截止日期和正数日起始日用本地 `YYYY-MM-DD`，禁止从 UTC 时间字符串截取日期。日程起止时刻用 Unix 毫秒时间戳。
- 按本地零点对应的日历日期计算相差天数，结果为 `diffDays + (includeStartDay ? 1 : 0)`。跨夏令时也按自然日计算。
- 文档、块及业务实体 ID 使用 `YYYYMMDDHHmmss-xxxxxxx`，前段为本地时间，后段为 7 位小写字母或数字。

## 开发阶段

Phase 0–4 优先打通读写和业务闭环，界面保持基础布局，动画、主题和视觉打磨留到 Phase 5。
