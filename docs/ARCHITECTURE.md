# 架构说明

## 目标

把 DeepSeek Chat Completions 的扩展能力（思考、客户端工具、引用、标题、安全审核）映射成可渲染、可回放、可持久化的对话模型，并保持 Android 端的流畅与可维护性；同一套代码通过 `react-native-web` 在浏览器中调试。

架构地图、状态所有权、已知偏离与治理任务池见 [架构治理](architecture/GOVERNANCE.md)，影响边界的决定见 [架构决策记录](architecture/DECISIONS.md)。

## 分层

```text
L5  app/            组装：Provider、导航、启动引导
L5  ui/             展示：screens（页面）、components（消息/思考/工具）、primitives（设计系统）、navigation（路由契约）
L4  features/       状态与编排：chatRuntime、chatRun、streamReducer、settingsStore
L2  adapters/       实现：api（请求构造、SSE 传输/解析、错误翻译）、data（设置与会话日志仓储）、files、js、platform（ID、剪贴板、运行平台）
L0  domain/         纯逻辑：消息模型、客户端工具参数、引用编号、latest_reminder
L0  config/         常量与默认系统提示词：存储 key、超时、长度上限
L0  utils/          跨层纯函数：文本、URL；不得依赖平台或状态层
```

依赖只允许自上而下。`domain` 和 `config` 独立于应用层与平台实现，核心逻辑可直接用 Jest 覆盖。

### 架构门禁

oxlint 不做跨文件依赖分析，knip 只管未使用代码，两者都发现不了循环依赖与层次
倒置。`pnpm arch` 通过 `scripts/check-architecture.mjs` 检查以下规则。脚本复用项目的
TypeScript 解析器，读取静态导入、重导出、类型依赖、字面量 `import()`、`require()`
和 `import x = require()`。

| 规则                        | 约束                                                                            |
| --------------------------- | ------------------------------------------------------------------------------- |
| `domain`                    | 只能依赖自身与 `zod` schema；禁止 react / react-native / zustand / AsyncStorage |
| `config`                    | 不得依赖 `src/` 内的模块                                                        |
| `ui/primitives`、`ui/theme` | 不得依赖 features / adapters / app（主题由调用方注入）                          |
| `ui`                        | 不得依赖 `app`（路由契约由 `ui/navigation` 拥有）                               |
| `features`                  | 不得依赖 ui / app，也不得直接依赖 React Native / Expo / Web 平台包              |
| `utils`                     | 只放纯函数；不得依赖 features / adapters / ui / app 或平台包                    |
| `adapters`                  | 不得依赖 features / ui / app                                                    |
| 全局                        | 任何模块级别的循环依赖                                                          |

规则写在脚本里，CI 与 `pnpm check` 都会执行。出现分层违规时，输出包含引用位置和原因。

## 消息模型

```ts
AssistantMessage {
  content          // 纯文本回答，用于展示与回传
  segments[]       // 时间线：thinking | client_tool | text
  reasoning        // 回传用的 reasoning_content（有工具时为最后一步）
  clientToolCalls[]// 当前子轮次的客户端工具调用
  toolRounds[]     // 已完成的工具子轮次，用于回放请求历史
  annotations[]    // 引用角标
  status           // streaming | awaiting_tool | complete | error | aborted | refused
}
```

`segments` 保留模型输出的真实顺序：思考 → 搜索 → 思考 → 阅读网页 → 回答。UI 把相邻 thinking 合并为可折叠块，网页工具（`web_search` / `web_fetch`）渲染为带来源的卡片并参与过程折叠，论文查阅也参与过程折叠，同一回答按版本合并重复下载卡片。其他工具按类型展示操作或结果，text 渲染为 Markdown。

消息模型和事件契约分别在 [`schema.ts`](../src/domain/chat/schema.ts) 和 [`conversationEvent.ts`](../src/domain/chat/conversationEvent.ts) 用 Zod 定义；[`conversationProjection.ts`](../src/features/chat/conversationProjection.ts) 的 `applyConversationEvent` 把已提交事件归并为消息。写入和冷启动读取使用同一事件契约。

`ask_user` 调用会暂停运行，等待用户作答后再继续（只有 `choice` 允许输入自定义回答）。提问支持三种作答形式：`choice`（2–4 个选项，可多选）、`score`（按档位打分，最多 6 档）、`boolean`（是或否）；结果按 `{type, selected 或 value, custom}` 回传，旧结果没有 `type` 时按 `choice` 解析。自定义输入框聚焦期间暂停计时，失焦、离开页面或应用退到后台时恢复剩余计时，60 秒内未确认则按“未选择”返回并继续运行。

用户消息额外保存两个发送时快照：`reminder`（官方 `latest_reminder` 内容）与 `envInfo`（`<env_info>` 块）。请求构造时 `composeUserContent` 用 `<user_query>` 包裹正文，历史回放沿用当时的快照，而不是用当前设置重新计算。

## 流式链路

```text
ChatScreen.submit
  └─ chatRuntime.sendMessage
       └─ chatRun.executeChatRun
            ├─ 提交 run.started → 归并用户消息与助手占位
            ├─ 提交 conversation.title.updated（首轮兜底标题）
            ├─ 提交 model.started → 发起 DeepSeek 请求
            ├─ 提交 model.delta_batch → 归并流式输出
            ├─ 提交 model.ended
            ├─ 提交 conversation.title.updated（模型标题）
            ├─ 提交 tool.started → 执行客户端工具 → 提交 tool.ended
            └─ 提交 run.ended → 归并终态、释放运行
```

`chatRuntime` 管理当前运行与取消，`chatRun` 负责单次执行的流式缓冲和工具回传。
发送、流式归并和工具回传等操作都通过会话队列提交事件。主动停止会取消请求，清空或
删除会话先等待运行收尾。已结束运行的迟到回调会被忽略。

设计要点：

1. **纯函数归并**：`applyStreamChunk` 不触碰 React，便于测试思考/工具/拒答等边界。
2. **批量更新**：按 [`CHAT_LIMITS.streamFlushIntervalMs`](../src/config/appConfig.ts) 批量归并 chunk，减少 React 更新与 Markdown 重排。
3. **显式终态**：完成、截断、拒答、中止、失败有对应的界面反馈。客户端工具调用在执行并回传结果后继续生成，模型请求不可用工具时收为可重试的失败。
4. **回传正确性**：`requestBuilder` 从消息模型还原各轮思考、工具调用及其结果。详见 [DeepSeek API 集成](DEEPSEEK_INTEGRATION.md#回传)。
5. **拒答清理**：收到 `content_filter` 后清空思考与正文，仅保留工具卡片，避免展示已流出的违规文本。

## 持久化

- 每个会话的 raw event JSONL 是消息、标题、模型历史、中断恢复和诊断的持久化来源；
  标题通过独立的 `conversation.title.updated` 事件写入并在投影时直接回显。
  [`chatRuntime`](../src/features/chat/chatRuntime.ts) 保存内存投影，实时提交和冷启动重放
  共用 [`conversationProjection`](../src/features/chat/conversationProjection.ts) 的
  `applyConversationEvent`；投影保持纯函数，不依赖 store、仓储或运行环境。
- Android 和 iOS 在应用私有目录保存 JSONL 分段，Web 在 IndexedDB 保存同样的分段。
  会话级顺序和中断清理由日志仓储处理。平台布局与事件契约见
  [对话事件日志](DIAGNOSTICS.md)。
- AsyncStorage 存放设置。Skill 是 `skills/<名称>/SKILL.md` 与同目录参考文件的真实
  文件键，`skillCatalog` 扫描清单生成目录；文件工具与文件页共用 `workspacePort`。
  原生端用 SecureStore 保存 API Key，Web 端在页面内存中持有。

## 主题与自适应

- `ThemeProvider` 读取系统配色与设置，提供语义色板（背景、表面、边框、强调色等）。
- 页面使用 `react-native-safe-area-context` 处理刘海与手势条；输入框底部自适应 inset。
- Android 使用 edge-to-edge 模板配置（由 `expo prebuild` 生成）。edge-to-edge 下键盘不再缩小窗口，首页用 `KeyboardAvoidingView`（`behavior="padding"`）把输入区顶到键盘上方。
- Web 端由 `react-native-web` 渲染。确认框和操作菜单统一由 `DialogHost` 渲染（原生端走 `@rn-primitives/dialog`，Web 端用 `Modal`），外链使用 `Linking` 打开。
- 原生端通过 `expo-clipboard` 复制回复。Web 端使用浏览器的 Clipboard API。重新生成从选中的回复开始截断并重写后续轮次。

## 扩展点

| 需求                           | 改动位置                                                                                                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 文件上传 / 图片                | 扩展 `api/types.ts` 的消息 content 类型 + `requestBuilder` + Composer                                                                                                            |
| 文件浏览 / 预览                | `features/files/workspaceBrowser` + `features/files/libraryBrowser` + `FilesScreen`（目录、统一名称搜索与资料库论文共用一套视图）/ `FilePreviewScreen`；HTML 隔离边界见 ADR-0017 |
| 阅读器                         | 自有渲染的 H5 阅读器，提供定位、高亮、批注原语，人和 agent 共用同一套操作；设计见 [阅读器与协作操作](INTERACTIVE_UI.md)                                                          |
| Skill 文件                     | `features/extensions/skillFile`（格式校验）+ `skillCatalog`（目录扫描）+ `workspacePort` / `fileOperations`（读写）；见 ADR-0019                                                 |
| 点击文件                       | `MarkdownText` 的 `onOpenPath` 和 `filePaths` 中的应用内路径校验                                                                                                                 |
| 运行中向用户提问               | `features/extensions/askUser` 的提问队列 + `ask_user` 工具定义 + `AskUserCard`                                                                                                   |
| 语音输入 / TTS                 | 新增 `api/audio` + Composer 麦克风按钮                                                                                                                                           |
| 客户端工具（function calling） | `features/extensions/clientTools` 生成每轮工具快照，`toolDefinitions` 定义 Zod schema；供模型声明、直接调用和脚本子调用共用                                                      |
| 联网搜索 / 网页读取            | `adapters/api/webTools` 直连 DeepSeek Search / Fetch API + `toolDefinitions` 的 `web_search` / `web_fetch` + `ToolCard`；受设置页开关控制，不进入 `code_exec`                    |
| 会话分片存储                   | `adapters/data/conversationLog` 的仓储与平台适配                                                                                                                                 |
| 凭据存储                       | `credentialsRepository.ts`（原生）和 `credentialsRepository.web.ts`                                                                                                              |

[`code_exec` 设计与维护说明](CODE_EXEC.md)记录脚本接口、宿主工具桥接、各平台的执行后端及验证方式。

## 阅读器正文

[reader-web](../reader-web/src/main.tsx) 是独立编译的展示层。它从宿主共享领域类型、运行配置和[消息协议](../src/ui/components/reading/readerProtocol.ts)。[构建脚本](../reader-web/build.mjs) 将 SolidJS、正文脚本和 CSS 内联到 HTML 模板。[readerHtml](../src/ui/components/reading/readerHtml.ts) 注入转义后的文档数据、主题与初始位置，原生 WebView 和 Web iframe 加载同一份 HTML。

[通信桥](../reader-web/src/bridge/transport.ts) 按文档版本过滤消息。[useReader](../src/ui/hooks/useReader.ts) 收到就绪事件后同步标注、讨论和阅读设置，继续负责保存进度和调用宿主操作。选区偏移与复制由[原生选区逻辑](../reader-web/src/dom/selection.ts) 处理。

## pnpm 依赖布局

仓库使用 pnpm 的默认 isolated 布局。pnpm 版本以 [CI 配置](../.github/workflows/ci.yml) 为准。

- Metro 解析符号链接。修改运行时依赖后，用 `pnpm export:android` 和 `pnpm export:web` 检查对应平台的模块图。
- 原生工程由 `expo prebuild` 生成，`android/settings.gradle` 通过 `expo-modules-autolinking` 与 React Native Gradle 插件自动解析依赖路径，因此 `@react-native/gradle-plugin`、`@react-native/codegen` 仍在 `devDependencies` 中显式声明。
- 代码检查使用 oxlint / oxfmt（Rust 单二进制），不经过 ESLint 插件解析，pnpm isolated 布局下没有额外的插件提升问题。
- 新增原生库后，如果 Gradle 找不到其路径，优先检查该库是否需要在 `devDependencies` 中显式声明，或先执行 `pnpm expo prebuild --clean`。
