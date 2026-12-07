# 架构治理

本文件记录 MoreChat 的架构地图、状态所有权、单一事实来源、已知偏离和治理任务池。
它服务于一个持续循环：扫描 → 找偏离 → 分析调用方 → 选总复杂度最低的方案 →
建基线 → 完成迁移 → 删除旧实现 → 复审 → 验证 → 加防回归约束。

改动在独立分支上进行，每批独立提交。

## 判定标准

一批改动只有同时满足以下条件才算完成：

1. 目标语义只有一个权威实现，旧实现已删除。
2. 行为基线（相关 Jest 用例）在改动前后一致；新增行为有对应用例。
3. `pnpm arch`、`pnpm typecheck`、`pnpm lint`、`pnpm knip` 通过；涉及格式时
   `pnpm format:check` 通过。
4. 架构规则变化同步进 [`scripts/check-architecture.mjs`](../../scripts/check-architecture.mjs)、
   [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) 和本文件。
5. 提交信息符合 [提交规范](../CONTRIBUTING.md)。

## 分层与职责

```text
App.tsx
  └─ src/app        组装：Provider、导航、启动引导、生命周期副作用
       ├─ src/ui    展示：screens（页面）、components（业务展示）、primitives（设计系统）、theme
       ├─ src/features  状态与编排：chat / settings / extensions
       ├─ src/adapters  实现：api、data、files、js、platform（平台能力）
       ├─ src/domain    纯模型与规则：消息、设置、引用、用户元信息、文件路径
       ├─ src/config    常量与默认提示词
       └─ src/utils     跨层纯函数（文本、URL；不得依赖平台与上层）
```

依赖方向：

- `app` 可以依赖所有下层；`ui` 可以依赖 `features`、`adapters`、`domain`、`config`、`utils`。
- `ui` 不得依赖 `app`：路由参数是 UI 与组装层共享的契约，权威定义放在 UI。
- `features` 不得依赖 `ui` / `app`，也不得直接依赖 React Native 或 Expo 平台包；
  平台差异通过 `adapters/platform` 暴露。
- `adapters` 不得依赖 `features` / `ui` / `app`；`adapters/platform` 可以被上层使用。
- `domain` 只依赖自身与 `zod` schema；`config` 不依赖 `src/`；`utils` 只依赖 `config` / `domain` 和纯 JS 库。
- 任何模块级循环依赖都不允许。

这些规则由 `pnpm arch` 执行；规则表是唯一权威，文档只做解释。

## 依赖概况

依赖方向、模块数量、依赖边和扇入扇出以 `pnpm arch` 的输出为准。本文不记录这些
快照，避免每次改动后同步数字。

## 状态所有权

| 状态                 | 权威位置                          | 持久化                                       | 备注                                                           |
| -------------------- | --------------------------------- | -------------------------------------------- | -------------------------------------------------------------- |
| 会话列表、消息、标题 | `features/chat/chatRuntime`       | 会话 raw event JSONL                         | 提交后更新内存投影，重放后按已提交事实恢复中断                 |
| 当前运行与取消       | `features/chat/chatRuntime`       | 无                                           | `streaming` 是给 React 的镜像，运行句柄只由 `chatRuntime` 持有 |
| 单次运行的流式缓冲   | `features/chat/chatRun`           | 无                                           | 每次运行独立缓冲，按批次提交 `model.delta_batch`               |
| 设置                 | `features/settings/settingsStore` | AsyncStorage `settings`                      | 写入前统一 `normalizeSettings`                                 |
| API Key              | `features/settings/settingsStore` | SecureStore（原生）/ 页面内存（Web）         | 不在 AsyncStorage 中                                           |
| Skill 列表           | `features/extensions/skillsStore` | `skillCatalog` → `fileStorage` 的 `skills/*` | `SKILL.md` 是唯一事实来源，写入后刷新                          |
| 待回答的 `ask_user`  | `features/extensions/askUser`     | 无                                           | 冷启动按已提交事件补记中断终态                                 |
| 对话框队列           | `ui/primitives/dialogStore`       | 无                                           | 全局 `DialogHost` 渲染                                         |
| 主题                 | `ui/theme/ThemeProvider`          | 设置持久化                                   | `ThemeMode` 由 domain 定义                                     |
| 页面临时状态         | 各 screen                         | 无                                           | 选中会话、输入草稿、滚动跟随、键盘 inset                       |

共享可变状态只允许出现在 store 内；模块级变量仅用于进程级单例（`chatRuntime`、
`pendingMutation`、QuickJS engine），并在测试里通过模块隔离重置。

## 单一事实来源

| 关注点                       | 权威位置                                                     | 主要调用方                                 |
| ---------------------------- | ------------------------------------------------------------ | ------------------------------------------ |
| 运行时常量、限额、存储 key   | `src/config/appConfig.ts`                                    | 全仓库                                     |
| 默认系统提示词               | `src/config/defaultSystemPrompt.ts`                          | `requestBuilder`                           |
| 消息 / 工具 / 会话模型       | `src/domain/chat/schema.ts`（`types.ts` 为类型重导出入口）   | features、adapters、ui                     |
| 设置默认值与枚举             | `src/domain/settings/types.ts`、`options.ts`、`normalize.ts` | 设置页、请求构造                           |
| 默认模型与图片能力           | `src/domain/settings/models.ts`                              | 设置页、`chatRuntime`、`requestBuilder`    |
| 可选模型列表                 | DeepSeek `GET /models`（`adapters/api/modelsClient`）        | 设置页模型选择、`settingsStore.loadModels` |
| 网页工具能力                 | `src/domain/chat/capabilities.ts`                            | 工具注册、`env_info`                       |
| 引用编号与 Markdown 标记     | `src/domain/chat/citations.ts`                               | `MarkdownText`、`CitationSources`          |
| 应用内路径规则               | `src/features/extensions/filePaths.ts`                       | 文件工具、预览、Markdown 链接              |
| 应用内文件读取               | `src/features/extensions/appFiles.ts`                        | 文件工具、文件预览                         |
| 客户端工具契约（Zod schema） | `src/features/extensions/toolDefinitions.ts`                 | 工具声明、参数校验、脚本白名单             |
| 事件契约与结构校验           | `src/domain/chat/conversationEvent.ts`                       | 冷启动重放、事件校验                       |
| Skill 格式与目录             | `src/features/extensions/skillFile.ts`、`skillCatalog.ts`    | 文件工具、文件预览、`skillsStore`          |
| 设计令牌                     | `src/ui/theme/tokens.ts`                                     | 全部 UI                                    |
| 架构边界                     | `scripts/check-architecture.mjs`                             | `pnpm arch`、CI                            |

“唯一来源”指同一语义只有一处定义；展示文案可以派生，但不得各自维护一份规则。

## 已知偏离与任务池

状态：`todo` / `doing` / `done` / `deferred`。`deferred` 必须写明原因或待确认事项。
条目完成后从本表移除；验证记录留在对应提交、测试与 ADR 中。

| ID   | 问题                                        | 目标                                            | 风险 | 验证     | 状态                                     |
| ---- | ------------------------------------------- | ----------------------------------------------- | ---- | -------- | ---------------------------------------- |
| G-12 | 日志只有零散 `console.warn`，无统一观测出口 | 评估是否引入最小 logger；客户端暂无远端采集需求 | 低   | 设计确认 | deferred（无明确产品需求，避免新增抽象） |

## 每轮闭环

1. 在任务池取一项，先写清调用方和契约。
2. 跑相关测试，记录基线；必要时补特征测试。
3. 迁移全部调用方，删除被替代实现。
4. 跑 `pnpm arch` + `typecheck` + 相关测试；按影响扩大到 `lint` / `knip` / 全量测试。
5. 独立复审 diff：命名、依赖方向、异常路径和数据契约。
6. 提交；更新任务池与 ADR。

## 验证

检查入口以 [`package.json`](../../package.json)、`pnpm check` 和
[CI 配置](../../.github/workflows/ci.yml) 为准。本文不记录某次运行的模块数、用例数
或通过状态；需要判断当前状态时直接运行检查命令。
