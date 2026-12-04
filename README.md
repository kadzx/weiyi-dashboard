# Weiyi Dashboard

Windows 本地优先的双链笔记与日程应用。当前仓库包含设计文档、开发规则和源码目录骨架，尚未初始化 Electron 工程。

| 开发入口 | 需求与设计 |
| --- | --- |
| [全局规则](RULES.md) | [项目范围与路线图](docs/总项目文档.md) |
| [主进程规则](src/main/RULES.md) | [后端模块、存储与 IPC](docs/项目后端文档.md) |
| [渲染进程目录](src/renderer/src/) | [前端设计](docs/项目前端文档.md) |

共享类型和契约放在 `src/shared/`，主进程代码放在 `src/main/`，桥接 API 放在 `src/preload/`。空目录由 .gitkeep 保留。

应用运行时在用户选择的工作区创建 data、history 和 .index。开发目录不存放用户笔记、附件或数据库。
