# 阅读器与协作操作

**一句话定位**：我们做的是一个**阅读器**——把论文、博客渲染成可读的文档，提供定位、高亮、批注这些操作；人和 agent 调用**同一套操作原语**，agent 只是另一个调用者。

现有的 `page_action`（观察控件、按 ref 点击）是过渡实现，只保留到 `reader` 上线。

## 1. 边界：做什么，不做什么

| 决定                | 备选                                | 理由                                                                                 |
| ------------------- | ----------------------------------- | ------------------------------------------------------------------------------------ |
| 自有渲染阅读器      | 在线页面注入（插件式）              | WebView 没有扩展的隔离世界，注入层会被页面脚本篡改；且阅读需要稳定的块树、离线与回放 |
| 人和 agent 共用原语 | 给 agent 单独开一套动作通道         | 同一份数据、同一套回执，人标的和 agent 标的才能互相看见                              |
| 标注存 SQLite       | 写进文档 / `window.__annotations__` | 文档是可替换的产物，标注是可累积的数据，生命周期不同                                 |
| 不做隔离空间        | ego(lite) 式任务空间                | 场景是单人协同阅读，没有多 agent 并发与「别抢用户标签页」的问题                      |
| 不做自动重载        | 文件监听自动刷新                    | 自动刷新会在用户阅读中途跳页；改为标记过期 + 手动重载                                |
| 图片、PDF 留在原生  | 全部塞进 H5                         | 缩放、内存、首帧都是原生更好；PDF 没有文本层，进 H5 也拿不到锚点                     |

## 2. 术语

| 术语         | 含义                                                       | 不要叫                           |
| ------------ | ---------------------------------------------------------- | -------------------------------- |
| **阅读器**   | 承载文档的 H5 应用，有预览与阅读两种模式                   | 互动页、WebView 页面             |
| **文档**     | 被阅读的单个文件（HTML / Markdown / 代码），渲染后形成块树 | 页面、网页                       |
| **块**       | 文档的结构单元：标题、段落、列表、代码、图                 | 控件、元素                       |
| **锚点**     | 指向文档中一段文本的位置，用文本片段表达                   | ref、selector                    |
| **标注**     | 人或 agent 在锚点上产生的高亮或批注，存 SQLite             | 标记（口语可用，文档统一写标注） |
| **选区**     | 用户当前选中的文本范围，瞬时状态                           | 选中项                           |
| **文档状态** | 块树 + 标注 + 版本号的组合，操作返回它                     | 快照、观察                       |
| **协作会话** | 一次「一起阅读」的运行，绑定一个文档                       | 互动模式                         |
| **桥**       | 阅读器 H5 与宿主 RN 之间的消息协议                         | 通道、postMessage                |
| **宿主**     | RN 侧：文件、SQLite、模型调用、工具执行                    | 客户端                           |

## 3. 承载形态

**单一产物，两种模式。** 阅读器用 Vite + React 构建成一个自包含 HTML（所有 JS/CSS 内联），由宿主通过 WebView 的 `source={{html}}` 加载。同产物两种启动模式：

- **预览模式**：只读渲染，无工具栏、无标注，最快出图；
- **阅读模式**：完整工具栏、标注、与 agent 协作。

**工程形态**：monorepo，`packages/reader`（Vite + React）、`packages/protocol`（桥协议的类型与 schema），现有应用保持原位，不急着搬进 `apps/`。

**两条红线**：

1. **不做多资产打包**。WebView 保持 `allowFileAccess=false`、CSP `default-src 'none'`，所以产物必须单文件、无外链。构建后由脚本生成一个导出 HTML 字符串的 TS 模块。
2. **两个 realm**。阅读器外壳是我们的代码；文档放在 `sandbox="allow-scripts"` 的嵌套 iframe 里，两者只通过桥通信，永不共享 JS 作用域。

**桥协议**：请求/响应带 `id`，事件与响应分离（`selection.changed` 是事件，`{id, result}` 是响应），并带 `protocol` 版本号。主题 token 由宿主在初始化时下发，保证与原生一致。

## 4. 文档模型

- **来源**：`workspace/` 下由 `write_file` 生成的 HTML、Markdown、代码文件；或 `downloadeds/` 里下载来的文章。
- **结构**：宿主与阅读器共同维护块树，每块有 `id`、类型、文本、层级。
- **锚点**：Chrome 文本片段模型（`prefix-,start,end,-suffix`）。块 id 与偏移只作缓存，一律靠文本重新匹配——这同时解决了「文档改版后还能不能定位」。
- **版本**：文档版本号随内容或结构变化递增；写操作携带期望版本，冲突显式返回。

## 5. 操作原语

| 操作                             | 语义                       | 关键参数         |
| -------------------------------- | -------------------------- | ---------------- |
| `reader.outline()`               | 取目录与块结构             | —                |
| `reader.locate(target)`          | 定位并滚动到目标           | 文本片段 / 块 id |
| `reader.highlight(range, style)` | 高亮一段                   | 文本片段 + 颜色  |
| `reader.unhighlight(range)`      | 取消高亮                   | 同上             |
| `reader.annotate(range, text)`   | 写批注                     | 文本片段 + 文本  |
| `reader.query(filter)`           | 读文档状态：块、标注、选区 | 过滤条件         |
| `reader.reload()`                | 重读文件并重建文档         | —                |

约定：操作幂等、返回最新文档状态与版本号；错误码固定为 `not-found`（锚点不存在）、`stale`（版本过期）、`conflict`（并发修改）；一次调用只改一处，批量交给脚本。

**定位粒度**参照 Chrome 的 `#:~:text=`，以句子为最小匹配单元。位置因此可分享、可回放。

## 6. 标注

- **存储**：SQLite，与文档文件分离。`documents(path, content_hash, version, updated_at)`、`annotations(id, document_id, kind, color, text, anchor_json, author, created_at, state)`，`state ∈ active | rematched | orphan`。
- **写入**：`highlight` / `annotate` 直接落库，不写回文件，因此不会自己制造「文档过期」。
- **加载**：按 `content_hash` 取标注并逐条重匹配；唯一命中更新缓存并标 `rematched`，多命中或零命中标 `orphan`，数据保留、界面提示。
- **查询**：agent 通过 `reader.query` 读，标注不在文档里，`read_file` 读不到。
- **依赖**：新增 `expo-sqlite` 适配层（web 端需额外 wasm 配置），SQL 只出现在 `adapters/**`。

## 7. 内容获取

- **目录**：`downloadeds/`，与 `workspace/`、`skills/` 平级。**只允许下载工具写入**，通用写工具禁止写入，否则白名单形同虚设。
- **白名单**：默认 `arxiv.org`、`github.com`、`huggingface.co`，配置集中在 [appConfig.ts](../src/config/appConfig.ts)。
- **下载**：`download(url)` 校验白名单后由宿主请求——禁 `file://`、禁内网、限制重定向/体积/超时，落盘并返回类型。
- **源站优先**：arXiv 有 HTML 版（`arxiv.org/html/<id>`）就不碰 PDF；GitHub 与 HuggingFace 取 raw Markdown。
- **PDF**：留在原生预览，引入原生渲染依赖（候选 `react-native-pdf`、`react-native-better-pdf`、`react-native-neurodoc`）。阅读器不承载，**这一版不支持 PDF 标注**。
- **OCR**：只为 agent 取文本，用 DeepSeek `POST /v1/tools/ocr`（`rich_layout_recognition` 带角色与坐标），结果作为工具消息回传，不生成 HTML。

## 8. agent 的工具面

- **单步**：`reader` 工具，`op` + 参数；同一份实现同时供 UI 手势调用。
- **组合**：`code_exec` 注入 `reader` 对象，脚本可循环、批量、条件判断，`return` 任意 JSON。脚本只能看到 `reader`，读原文与处理文本走 `read_file` / `tools.call`。
- **获取**：`download` 独立成工具，阅读器与浏览器都不负责联网。
- **列表**：协作模式的工具 = 对话工具（不含 `ask_user`）+ `reader`；轮次与并发沿用 64 / 128。

## 9. 人机协作

- **接管**：用户选中、滚动、加标注即取得控制权；宿主记录选区，agent 下次 `query` 能看到。
- **打断**：在途请求与脚本按取消信号中止，已派发的操作不重复。
- **冲突**：人与 agent 同时改同一处，按版本号让后者失败并提示重新读取。
- **过期**：文件被外部改写后标记过期并提示，由人或 agent 手动 `reload`，绝不自动刷新。

## 10. 与现有实现的关系

| 现有模块                                                         | 去向                                               |
| ---------------------------------------------------------------- | -------------------------------------------------- |
| [pageDocument.ts](../src/features/interaction/pageDocument.ts)   | 渲染容器与消息通道继续用，逐步让位给阅读器产物     |
| [pageTools.ts](../src/features/interaction/pageTools.ts)         | `page_action` 收缩为过渡，`reader` 上线后删除      |
| [InteractionScreen.tsx](../src/ui/screens/InteractionScreen.tsx) | 接管、打断、过期提示保留，入口换成阅读器手势       |
| [preview/](../src/ui/components/preview)                         | HTML 预览换壳；Markdown、Code/JSON/YAML 迁入阅读器 |
| [filePaths.ts](../src/features/extensions/filePaths.ts)          | 新增 `downloadeds/`，区分读写权限                  |

## 11. 迁移顺序

1. 阅读器外壳：Vite 单文件 + 桥 + 主题 token，先接 HTML 预览。
2. 文档模型 + `outline` / `locate`（只读）。
3. 标注：SQLite 适配层 + 重匹配 + `reader.query`。
4. Markdown 与 Code/JSON/YAML 迁入，原生 Markdown 样式对齐。
5. `downloadeds/` + 白名单下载，源站 HTML/Markdown 优先。
6. 原生 PDF 渲染依赖接入（与阅读器并行）。
7. `reader` 替换 `page_action`，`code_exec` 注入 `reader`，收掉 ref 语义。

## 12. 待定

1. **PDF 渲染依赖选型**：Expo 预构建兼容、包体积、是否暴露文本层。
2. **PDF 标注是否排期**：取决于选型能否给出文本层或字符坐标。
3. **OCR 的隐私与成本**：文档离开设备；是否允许单篇临时关闭。
4. **白名单粒度**：只按主机，还是主机 + 路径；是否允许单次临时放行。
5. **是否保留单步 `reader` 工具**：`code_exec` 注入 `reader` 后它是否还有独立价值。
6. **SQLite 备份与迁移**：诊断导出是否需要带上标注；schema 用 `PRAGMA user_version` 递增。

## 语音（后续）

录音、识别、合成与播放由宿主负责，可复用的时刻是「用户开始接管」与「指令已就绪」。按下即接管并停止输出与排队操作，识别结果作为普通指令发送。[DeepSeek 语音识别](https://api-docs.deepseek.com/zh-cn/guides/asr/) · [DeepSeek 语音合成](https://api-docs.deepseek.com/zh-cn/guides/tts/)
