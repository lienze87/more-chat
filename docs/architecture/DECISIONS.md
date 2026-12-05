# 架构决策记录

记录会影响模块边界、状态所有权、数据契约和验证方式的决定。每条决策包含背景、
决定、后果；被推翻时保留原文并标注 `Superseded by`。

## ADR-0001：在隔离 worktree 中分批治理

**背景**：这次治理会同时触及分层、契约与大量 UI 文件，直接在主工作区连续改动
难以隔离实验、回滚单批改动，也容易与用户已有工作混淆。

**决定**：在独立 worktree（`../more-chat-arch`，分支 `arch/entropy`）中执行；
每批完整闭环独立提交；主工作区保持干净。每批只做一类语义迁移，不把无关重命名
混进同一提交。

**后果**：提交历史即治理记录；跨批冲突需要显式合并。验证命令在 worktree 内执行，
Windows 下 Jest 需显式设置 `NODE_OPTIONS=--experimental-vm-modules`（G-17 后已取消：
`pnpm test` 直接在脚本里传 Node 参数，见 [`GOVERNANCE.md`](GOVERNANCE.md)）。

## ADR-0002：分层规则由脚本执行，而不是只写在文档里

**背景**：`oxlint` 不做跨文件依赖分析，`knip` 只看未使用代码，都无法阻止循环依赖
和层次倒置。

**决定**：`scripts/check-architecture.mjs` 用 TypeScript AST 解析静态导入、重导出、
类型依赖和字面量动态导入，作为规则表唯一权威；CI 与 `pnpm check` 都执行。新增边界
规则时，同时补 `__tests__/integration/checkArchitecture.test.js` 的 fixture。

**后果**：规则可执行、可测试；但只能分析静态可解析依赖，barrel 与运行时注入不在
覆盖范围内，因此仍禁止无意义 barrel。

## ADR-0003：路由参数契约归 UI

**背景**：五个 screen 都从 `app/navigation/types` 导入 `RootStackParamList`，形成
`ui -> app` 反向依赖；`app` 负责组装，本不应被展示层反向依赖。

**决定**：路由参数类型迁移到 `src/ui/navigation/types.ts`，由 UI 拥有；`app` 的
导航器反向导入。架构门禁增加 `ui` 不得依赖 `app` 的规则。

**后果**：`ui/routes` 成为页面契约的权威位置；新增页面时先改这里。`app` 仍负责
注册 screen 和选择初始路由。

## ADR-0004：枚举与模型目录共用运行时数据

**背景**：`normalizeSettings` 为 `reasoningEffort`、`safetyLevel`、`themeMode`、
`language` 各维护一份字符串数组，类型定义另起一套；模型视觉能力在 `chatEngine`
硬编码，`MODEL_PRESETS` 又不含实验性视觉模型。修改一个枚举或模型需要同步多个文件。

**决定**：`domain/settings/options.ts` 用 `as const` 数组同时导出类型和运行时列表，
`normalize` 用同一列表校验；`domain/settings/models.ts` 用一张模型能力表派生设置页
预设、默认模型解析和视觉能力判断。

**后果**：新增枚举值或模型只改一处；未知模型默认不支持图片。`types.ts` 只保留
`Settings` 形状与默认值，并重导出枚举类型，调用方路径不变。

## ADR-0005：服务端工具能力表是声明与描述的唯一来源

`Superseded by` ADR-0018。

**背景**：`requestBuilder` 用 `settings.webSearch` / `settings.readUrl` 拼 API 工具，
`chatEngine` 又用同一组开关拼 `<env_info>` 的中文能力清单。两边各自维护一份映射，
新增工具或改文案会漂移。

**决定**：`domain/chat/capabilities.ts` 定义能力表（API 类型、设置开关、展示名称），
请求构造和能力描述都从 `enabledServerToolCapabilities` 派生。

**后果**：工具声明顺序与 `env_info` 顺序一致；新增服务端工具只改能力表。`env_info`
仍保留客户端固定能力（本地文件、JavaScript 执行），因为它们不来自设置开关。

## ADR-0006：Skill 文件读取只有一个入口，访问级别显式传入

`Superseded by` ADR-0019。

**背景**：模型工具只允许读取已启用的 Skill，文件预览允许读取任意已安装的 Skill；
两处各自解析 `skills/<名称>/<路径>` 并检查 `Object.hasOwn`，路径规则和权限差异都
可能漂移。

**决定**：`features/extensions/appFiles.ts` 提供 `readSkillFile` 与 `readAppFile`，
用显式的 `skillAccess: 'enabled' | 'all'` 表达调用方权限；`clientTools` 传 `enabled`，
`FilePreviewScreen` 传 `all`。`workspace/` 的读取也走同一入口。

**后果**：新增文件来源（例如未来只读资源目录）只需改 `readAppFile`。`workspaceFiles`
只保留工作区列表，不再重复提供读取函数。

## ADR-0007：平台能力只经 adapters/platform 进入业务层

**背景**：`chatEngine` 读取 `Platform.OS` 拼环境快照，`utils/ids` 依赖 `expo-crypto`，
`utils/clipboard` 依赖 `expo-clipboard`。业务层和工具函数直接绑定平台包后，无法在
不加载 React Native 的环境里测试，`utils` 也不再是纯函数层。

**决定**：新增 `adapters/platform`，容纳 `ids`、`clipboard`（含 Web 实现）和
`runtimePlatform`。`features` 与 `utils` 禁止导入 React / React Native / Expo /
React Navigation 包，规则加入架构门禁并配 fixture。

**后果**：feature 层可脱离 React 与平台测试；新增平台能力时先建 adapter，再由
feature 注入或调用。Web 与原生仍靠 Metro 的平台后缀选择实现。

## ADR-0008：页面只做编排，滚动与键盘状态归 UI hooks

**背景**：`ChatScreen` 同时保存 `activeId`、输入草稿、抽屉、滚动跟随、键盘
inset，还包含 rAF 合并、`FlatList` ref、用户滚动判定和 Web `visualViewport`
分支。页面级状态与可复用的交互机制混在一起，修改滚动策略需要读完整页面。

**决定**：把滚动跟随拆到 `useChatAutoScroll`，键盘避让拆到 `useKeyboardInset`，
用户气泡拆到 `UserMessageBubble`。滚动“是否切换跟随”的判断抽成纯函数
`resolveFollowing`，用单测覆盖原生与 Web 的差异。

**后果**：`ChatScreen` 只保留页面编排与发送/重试流程；滚动策略可独立测试。hook
是 UI 内部实现，不引入跨层依赖，也不需要新的全局状态。

## ADR-0009：服务端工具展示派生集中在一个纯函数模块

`Superseded by` ADR-0018。

**背景**：`ToolCallCard` 自己 switch `action.type` 生成标题与说明，
`ToolProcessDisclosure` 又独立判断 `search`、统计已完成的 `open_page` / `read_link`。
两处对同一批动作类型的解释可能漂移，且都难以脱离 React 测试。

**决定**：新增 `ui/components/serverToolPresentation.ts`，提供
`presentServerToolCall` 与 `presentServerToolProcess` 两个纯函数；两个组件只负责
布局和状态样式。

**后果**：新增服务端工具动作类型时只改展示模块；单测覆盖标题、域名回退、URL 去重
与未完成页面不计数的规则。

## ADR-0010：客户端工具注册表与工具定义分层命名

**背景**：`fileTools.ts` 实际注册了 `ask_user`、`code_exec` 等非文件工具，
`FileToolSnapshot`、`FileToolContext`、`FileToolDefinition` 也覆盖全部客户端工具。
命名把“文件操作”和“客户端工具协议”混在一起，新增工具时需要先分辨层次。

**决定**：统一为客户端工具命名：`clientTools.ts` 是运行时注册表与快照，
`toolDefinitions.ts` 是 Zod schema 与定义表；类型改为 `ClientToolSnapshot`、
`ClientToolContext`、`ClientToolDefinition`、`ClientToolResult`。真正只服务于文件
操作的 `FileToolWorkspace`、`FileToolError`、`fileOperations` 保留原名。

**后果**：文件操作与客户端工具协议边界清晰；`toolDefinitions.ts` 不再位于
`tools/index.ts` 这种浅 barrel 里。文档中的路径同步更新。

## ADR-0011：引用角标编号与来源列表共用同一排序结果

**背景**：`buildCitedMarkdown` 在插入角标时自行按 `end_index` 排序、按 URL 去重并
递增编号；`extractCitationSources` 为“参考来源”列表又实现了一遍。两套编号只要
过滤条件或排序有一处变化，正文角标就会和来源列表错位。

**决定**：`extractCitationSources` 成为编号权威：它过滤有效 URL 引用、按结束位置
排序、按 URL 去重并生成编号。`buildCitedMarkdown` 先用它得到 `sources`，再用
URL → 编号映射插入角标；两者共用 `sortedValidCitations`。

**后果**：正文角标与来源列表天然一致；非 `url_citation` 数据被统一忽略。代价是
`buildCitedMarkdown` 多一次 `sources` 遍历，但引用量很小，可忽略。

## ADR-0012：Skill 持久化经 repository，损坏记录隔离

`Superseded by` ADR-0019。

**背景**：`skillsStore` 直接拼 `skill/<name>` key、调用 `fileStorage`，并用
`JSON.parse(record) as SkillPackage` 信任磁盘内容。一条损坏记录会让整个 hydrate
失败；key 与包内名称不一致时还会留下无法清理的孤儿记录。这与其他数据仓储
（settings / conversations）的分层也不一致。

**决定**：新增 `adapters/data/repositories/skillRepository.ts`，集中 key 规则、
结构校验、读取与写入；`SkillPackage` 类型迁到 `domain/skills/types.ts`，避免
adapter 反向依赖 features。校验要求 name/description/enabled/files 类型正确、
文件内容均为字符串，且 key 后缀与包名一致；无效记录被跳过而不是中断整次加载。

**后果**：单个损坏 Skill 不再拖垮列表；store 只负责状态与并发安装去重。需要
排查损坏数据时可在 repository 的 load 结果上扩展诊断信息，而不是在 store 里解析
JSON。

## ADR-0013：助手消息的时间线归并是独立的纯逻辑

**背景**：`AssistantMessageView` 内嵌 `toBlocks`（合并相邻 thinking、保留正文索引）
与 `groupToolProcess`（把正文前的思考/工具折叠成过程组）。这两段决定时间线语义，
却只能通过完整渲染间接验证。

**决定**：抽到 `ui/components/assistantTimeline.ts`，导出块类型、`toBlocks` 和
`groupToolProcess`；组件只负责把块映射成卡片/文本。

**后果**：思考合并、时长、流式标记、工具分组和客户端工具顺序都有单测覆盖；组件
文件缩小，新增块类型时先改时间线模块。

## ADR-0014：会话变更统一经 updateConversation，只在真实变化时写盘

`Superseded by` ADR-0016。

**背景**：`chatStore` 的每个变更器都手写 `conversations.map(...)`、判断 id、调用
`touch` 和 `persist`。未知会话或已删除消息也会走一遍 map 并安排持久化；新增变更器
时容易漏掉 `touch` 或重复写盘。

**决定**：store 内部提供 `updateConversation(id, updater)`：先按 id 找到目标，
`updater` 返回原对象/`null` 表示无变化；只有返回新对象时才替换数组并调用
`persist`。所有会话级变更器改走该入口。

**后果**：状态更新与持久化规则只在一处；流式回调落到已删除的消息上不会写盘。
`deleteConversation` / `deleteAllConversations` 仍直接 set，因为它们改变的是列表
本身而不是单个会话。

## ADR-0015：对话 schema 同时定义类型与运行时契约

消息结构仍使用 Zod，持久化校验由 ADR-0016 的事件契约承担。

**背景**：`domain/chat/types.ts` 手写了一套对话类型，`conversationRepository` 又
手写 `isMessage` / `isConversation` 做结构校验。两套定义会随字段变化漂移；冷启动
解析只能信任其中一套，旧字段兼容逻辑也没有明确边界。

**决定**：新增 `domain/chat/schema.ts`，用 Zod 定义消息、工具、引用、会话和用量
结构；TypeScript 类型统一由 `z.infer` 派生，`types.ts` 只做稳定入口重导出。
`conversationRepository.load` 逐条执行 `conversationSchema.safeParse`，无效记录
直接丢弃，不再兼容旧结构。`domain` 分层规则显式允许 `zod`，其余平台/状态依赖
仍然禁止。

**后果**：新增字段只改 schema，类型和冷启动校验同步更新；不再需要维护手写
`isMessage`。旧数据如果缺少当前必需字段会被丢弃，这是明确的产品选择而不是兼容
路径。Zod 已在客户端依赖中（工具参数校验），不会额外引入运行时。

## ADR-0016：对话事件日志作为唯一持久化来源

会话创建、消息输入、标题、流式增量和工具结果都通过 raw event JSONL 提交。聊天、
请求历史、中断恢复和诊断从已提交事件派生；标题由独立的
`conversation.title.updated` 事件回显，不再从正文或助手消息推导。会话快照和独立
诊断写入路径已移除。此切换不做跨版本兼容，从空会话开始。事件契约、平台存储与恢复
顺序见 [对话事件日志](../DIAGNOSTICS.md)。

## ADR-0017：工作区浏览器与 HTML 预览的隔离边界

**背景**：文件页原本只有扁平路径列表，而模型工具层已经有目录、搜索、删除和移动
能力。产品需要“找到、打开、分享、偶尔清理”的常用操作，不需要通用文件管理器；
存储仍是扁平 KV，且明确不支持 PDF、二进制导入和大文件。HTML 需要执行脚本，Android
WebView 的跨设备版本差异只能靠能力下限处理。

**决定**：

- 文件页定位为工作区浏览器：目录/面包屑、名称搜索、元数据、打开、分享、重命名文件、
  删除文件/目录、复制路径；不做多选、上传、新建文件夹、移动目录、文件夹重命名、
  排序切换和回收站。列表固定为文件夹优先、名称升序；刷新通过下拉完成。目录超过
  `FILE_BROWSER_LIMITS.maxEntries` 项时，先按上述顺序排序再截断。
- UI 与模型工具共用 `createWorkspacePort` 和 `fileOperations`，UI 不直接调用
  `fileStorage` 的 mutation，保持路径校验、Skill 权限和串行 mutation 只有一份。目录删除
  在串行 mutation 中复核用户已确认的文件清单。
- 预览按格式分发：文本、Markdown、JSON、YAML、图片走原生渲染；HTML 在 Android/iOS
  使用独立 `react-native-webview`，预览 WebView 不设置 `onMessage`，关闭文件访问
  和顶层导航，外部链接交给系统浏览器；版本探测使用一次性的隐藏 WebView 读取 UA。
  Web 端使用不带 `allow-same-origin` 的 sandbox iframe。Android WebView 低于
  Chromium 110 时只允许查看源码。
- HTML 预览使用固定的 `https://morechat.preview/` base URL，获得稳定 origin；
  不同 HTML 文件因此共享该 origin 的 WebView 存储。`incognito` 会清理 cookie、缓存
  和表单数据，但保留 `localStorage` / IndexedDB，预览中的敏感数据不应写入其中。
  不解析同目录相对资源，HTML 需自包含或使用绝对 CDN 地址。

**后果**：工作区浏览器不提供完整文件管理器语义；目录是路径前缀，空目录和目录移动
仍不支持。HTML 脚本拥有自己的 WebView 环境，但没有应用桥；网络访问保持开放并在
界面上提示。目录超过展示上限时只展示文件夹优先、名称升序的前 N 项。新增
`react-native-webview` 原生依赖，需要 prebuild/重建 debug 包。后续若引入二进制、
导入或目录移动，应先改存储模型，而不是继续扩展当前浏览器。

## ADR-0018：网页工具改为客户端直连 Search / Fetch API

**背景**：服务端工具（`deepseek_web_search` / `deepseek_read_url`）由服务端执行，
客户端只能声明与展示，无法控制搜索参数、结果结构或单次读取的正文长度；同时
服务端工具会随声明一起产生签名回传与 `server_tool_event` 流事件，事件契约和
UI 都要为两类工具各维护一份路径。DeepSeek 已提供独立的 Search / Fetch JSON
API，客户端可以按设置页开关决定是否声明工具，并把结果作为普通客户端工具
回传。

**决定**：

- 删除请求里的 `deepseek_web_search` / `deepseek_read_url` 声明，以及消息模型、
  事件 schema、流式归并和回传里的 `server_tool_calls`、`server_tool_event`、
  `tool` 片段和 `server_tool_use` 用量字段。
- 新增 `adapters/api/webTools.ts`：绑定 Base URL / API Key，调用
  `POST /v1/tools/search` 与 `POST /v1/tools/fetch`，统一超时、错误翻译、
  搜索结果裁剪与正文截断。
- `domain/chat/capabilities.ts` 的能力表改为 `WEB_TOOL_CAPABILITIES`：一项设置
  开关对应一个客户端工具与一个 `<env_info>` 展示名。
- `toolDefinitions` 新增 `web_search` / `web_fetch`，并带 `feature` 标记；
  `createClientTools` 只注册设置页启用的工具。两者不设置 `programmatic`，
  因此 `code_exec` 的 `tools.call` 无法调用，工具说明也会明确提示。
- UI 用 `WebToolCard` 与 `webToolPresentation` 展示搜索词、网页标题和来源；
  过程折叠仍保留，但步骤类型从服务端 `tool` 改为 `web_tool`。
- 旧事件日志里的服务端工具字段由 Zod 剥除，不升级事件版本，避免丢弃仍可投影
  的历史对话；历史中的服务端工具卡片不再回放。

**后果**：网页工具完全受设置页控制，按成功请求单独计费；搜索/读取结果进入
普通客户端工具回传与回放路径，事件契约少一类载荷。新对话不再产生服务端
`annotations` 引用（历史引用仍可渲染），网页来源改由工具卡片展示。

## ADR-0019：Skill 是带格式校验的特殊文件

**背景**：Skill 原先由独立的 Skill 管理页维护，包体以 JSON 记录保存到
`fileStorage` 的 `skill/*`，`skills/<名称>/<路径>` 只是内存里拼出的虚拟路径。
记录、界面和路径三处各有一份事实，启用开关、导入和预览都要经过专门页面，
模型与文件页都无法直接编辑 Skill。

**决定**：

- Skill 的唯一事实来源是 `skills/<名称>/SKILL.md`，同目录的其他文件是参考文件。
  删除 JSON 包记录与 `skillRepository`，旧 `skill/*` 数据不再读取。
- `features/extensions/skillFile.ts` 负责清单格式：YAML frontmatter 只允许
  `name` / `description` / `enabled`，`name` 必须与目录名一致，正文不能为空；
  `skillCatalog.ts` 扫描清单生成目录，格式无效的清单被跳过。
- `skills/` 与 `workspace/` 都是真实文件，模型工具与文件页都可读写。写入
  `SKILL.md` 或参考文件前统一校验；删除 `SKILL.md` 等于删除整个 Skill；
  两个目录区之间不能移动文件，`SKILL.md` 本身不能移动。
- 移除 Skill 管理页、抽屉入口和 `Extensions` 路由。文件页从应用内根目录开始，
  `workspace/` 与 `skills/` 并列展示。`enabled` 只影响系统提示与目录检索，
  不改变文件本身的可读性。
- 删除 ZIP / GitHub 导入和 `expo-document-picker` 依赖。

**后果**：Skill 的创建、修改、停用和删除都通过普通文件操作完成，界面只保留
文件页与预览。格式错误在保存时被拒绝，文件预览展示具体原因；已安装的旧
Skill 需要重新创建。
