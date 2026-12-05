# DeepSeek API 集成说明

参考：<https://api-docs.deepseek.com/zh-cn/guides/build_a_chatbot/>

## 请求

以下是首轮请求示例，省略了其余客户端工具（文件、`code_exec`、`ask_user`）的声明。实际客户端版本取自 [package.json](../package.json)。

```json
{
  "model": "deepseek-flash",
  "messages": [
    {
      "role": "system",
      "content": "你是 More，一个运行在 MoreChat 应用中的智能助手。..."
    },
    {"role": "latest_reminder", "content": "2026-11-22,星期日,上海,App,中文"},
    {
      "role": "user",
      "content": "<env_info>\n客户端: MoreChat <version>\n平台: App（Android）\n可用工具: 联网搜索、阅读链接\n</env_info>\n\n<user_query>\nDeepSeek 有什么更新？\n</user_query>"
    }
  ],
  "stream": true,
  "thinking": {"type": "enabled"},
  "reasoning_effort": "high",
  "tools": [
    {
      "type": "function",
      "function": {
        "name": "web_search",
        "description": "…",
        "parameters": {"type": "object"}
      }
    },
    {
      "type": "function",
      "function": {
        "name": "web_fetch",
        "description": "…",
        "parameters": {"type": "object"}
      }
    }
  ],
  "safety_check": {"level": "high"},
  "title": {"enabled": true}
}
```

- 系统提示词固定在最前：`buildSystemPrompt` 把 `src/config/defaultSystemPrompt.ts` 的内置提示词与设置页内容拼成一条 `system` 消息，有本轮工具说明时，把它追加到同一条消息。
- `title` 只在会话首轮开启；标题在最后一个 chunk 的 `delta.title` 返回。
- `reasoning_effort` 仅在开启思考时发送。
- 设置页关闭「联网搜索」或「阅读链接」时，对应客户端工具不会出现在 `tools` 中；其余客户端工具（文件、`code_exec`、`ask_user`）仍会声明。声明顺序与 `toolDefinitions` 的注册顺序一致。
- 声明工具/安全/标题后，服务端会忽略 `temperature`、`top_p` 等参数，客户端不设置它们。
- 历史 assistant 消息按 [回传规则](#回传) 从已保存的消息和工具子轮次构造。

## 系统提示词

`buildSystemPrompt(settings.systemPrompt)`（`src/config/defaultSystemPrompt.ts`）负责拼接：

1. 始终以 `getDefaultSystemPrompt()` 为基底，定义 More 的人格、书写风格与行动准则；
2. 设置页内容 trim 后非空时，追加 `## 用户附加提示词` 段，并用 `<configured_prompt>` 包裹；
3. 附加内容为空时直接返回内置提示词，不会残留空段落。

请求把用户元信息与正文分开处理。

- `latest_reminder`：按官方「用户元信息标记」发送日期、星期、所在地、平台、语言，每条 user 消息前一条，并随历史回传。
- `<env_info>`：`buildEnvInfo` 在发送时生成，写入 `UserMessage.envInfo`，回放历史时保持当时的能力快照；只包含客户端版本、平台与可用工具，避免和 `latest_reminder` 重复同一事实。
- `<user_query>` 包裹用户正文。回放会话时携带发送时保存的 `<env_info>` 快照。

## 流式响应映射

| 服务端字段                | 客户端处理                                                   |
| ------------------------- | ------------------------------------------------------------ |
| `delta.reasoning_content` | 追加到当前 thinking segment                                  |
| `delta.content`           | 追加到 text segment 与 `content`                             |
| `delta.annotations`       | 保存引用，渲染为角标（服务端工具移除后，新对话通常不再返回） |
| `delta.title`             | 提交独立的会话标题事件（用户手动命名时不覆盖）               |
| `delta.refusal`           | 记录拒答说明                                                 |
| `finish_reason`           | `stop` 完成；`length` 标记截断；`content_filter` 进入拒答态  |
| `usage`                   | 记录 token 用量                                              |

## 网页工具（客户端 function calling）

联网搜索与网页读取不再使用服务端工具，改为本机直接请求 DeepSeek 独立工具 API：

| 工具         | 设置开关    | 请求                                                    | 计费                     |
| ------------ | ----------- | ------------------------------------------------------- | ------------------------ |
| `web_search` | `webSearch` | `POST {baseUrl}/v1/tools/search`，返回结构化搜索结果    | 每 1,000 次成功请求 5 元 |
| `web_fetch`  | `readUrl`   | `POST {baseUrl}/v1/tools/fetch`，返回网页 Markdown 正文 | 每 1,000 次成功请求 5 元 |

- `search` 请求发送 `query` 与 `count`（默认 5，最多 10），`query` 支持
  `site:`、`-"短语"`、`lang:`、`after:` 等搜索语法；客户端把结果压缩为
  标题、链接、站点、日期与摘要回传给模型。需要正文时模型再调用 `web_fetch`。
- `fetch` 只接受不含凭据的 HTTP/HTTPS 地址；正文超过
  `WEB_TOOL_LIMITS.maxContentChars` 时截断，并在结果里标记 `truncated`。
- 两个工具都绑定当前运行设置里的 Base URL 与 API Key，并受设置页开关控制；
  关闭后不会向模型声明。
- 两者**不是** `code_exec` 可调用的脚本工具：脚本只能调用文件工具与
  `write_file` 等 `programmatic` 工具，工具说明也会明确提示这一点。
- 工具结果以普通 `tool` 消息回传，下一轮按客户端工具规则回放；不再有
  `server_tool_calls` / `server_tool_event`。
- 网页工具卡片由 `WebToolCard` 展示查询词、网页标题与来源列表；过程摘要由
  `presentWebToolProcess` 生成。

旧事件日志中的 `server_tool_calls` / `server_tool_event` 字段在投影时被
Zod 剥除，历史中的服务端工具卡片不再回放；事件版本不升级，避免丢弃仍可投影
的历史对话。

## 客户端工具（function calling）

所有模型工具都由本机执行，走 OpenAI 兼容的 `tool_calls` 协议；文件工具、
网页工具、`code_exec` 与 `ask_user` 共享同一套注册、执行和回传链路。

### 流式拼装

```jsonc
// assistant delta 分片：第一个带 id / name，后续只带 arguments 增量
{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function",
  "function":{"name":"get_weather","arguments":""}}]}}]}
{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\"city\":"}}]}}]}
{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"上海\"}"}}]}}]}
{"choices":[{"delta":{},"finish_reason":"tool_calls"}]}
```

- `applyStreamChunk` 按 `index` 回填、按 `id` 累加，写入
  `AssistantMessage.clientToolCalls`，同时镜像成一个 `client_tool` 时间线片段；
- 参数在拼完之前可能不是合法 JSON，用 `parseToolArguments` 解析，失败返回
  `null` 而不是抛错；
- `finish_reason: "tool_calls"` 把消息停在 `awaiting_tool`，等待执行后继续下一轮。

### 回传

客户端工具的结果必须紧跟触发它的 assistant 消息，否则服务端拒收：

```jsonc
{"role":"assistant","content":"","tool_calls":[{"id":"call_1","type":"function",
  "function":{"name":"get_weather","arguments":"{\"city\":\"上海\"}"}}]}
{"role":"tool","tool_call_id":"call_1","content":"晴，24℃"}
```

`requestBuilder` 只回传 `status: completed / failed` 的调用结果。客户端文件工具用同一
份 Zod schema 生成模型声明并校验参数。文件缺失、路径冲突等预期失败以
`{"type":"error","message":"…"}` 回传，参数校验失败仍以错误文本回传。两种失败都在
工具卡片显示原因，并随历史回放。

- 历史中的工具子轮次与最终回复分别处理。失败或拒答的最终回复会被跳过，已记录的工具子轮次仍可回放。
- 存在思考内容时带上 `reasoning_content`。思考模式带工具时，DeepSeek 要求完整回传历史思考。
- 本轮 `read_image` 的回传同时携带文本和图片。图片仅保留在本轮运行内存中，后续对话只回放已保存的文本结果。

### 提问

- `ask_user` 是唯一会暂停当前运行的客户端工具：用户确认答案或停止生成后 Promise 才结束，结果以普通 `tool` 消息继续回传；冷启动时未回答的调用同样按“运行中”收尾。
- 超时与暂停计时的行为见[架构说明](ARCHITECTURE.md)。

### 恢复

冷启动重放会话日志后，客户端按已提交事件补记未闭合的工具、模型和运行终态。执行结果
未知的工具在卡片上显示中断，未完成的助手消息收尾为 `aborted`。此前提交的工具结果
和已完成的工具子轮次仍可用于后续请求。

## 引用

服务端工具移除后，新对话不再由服务端返回网页引用；历史会话中已保存的
`annotations` 仍按下面的规则渲染，网页工具卡片的来源列表另行展示。

`annotations[].url_citation` 的 `start_index`/`end_index` 以 **Unicode 码点**计数，而 JS 字符串按 UTF-16 计数。`citations.ts` 提供 `codePointIndexToCodeUnitIndex` 转换，并从后往前插入 `[n](morechat-citation:n)` 标记，避免偏移错乱；相同 URL 复用编号。

## 拒答

- 非流式：`content` 为空、`finish_reason=content_filter`；流式在最后一个 chunk 返回。
- 客户端收到后清空思考与正文（已流出的内容也会被移除），保留工具卡片，展示拒答文案。
- 输入命中审核时接口返回 `400 Content Exists Risk`，错误层会翻译成中文提示。

## 错误处理

| 状态     | 提示                     |
| -------- | ------------------------ |
| 400      | 参数错误或输入未通过审核 |
| 401      | API Key 无效             |
| 402      | 余额不足                 |
| 403      | API Key 无访问权限       |
| 404      | Base URL 错误            |
| 429      | 请求过于频繁             |
| 5xx      | 服务暂不可用             |
| 网络错误 | 检查网络后重试           |

## 传输实现说明

传输层通过 `expo/fetch` 发送 POST 请求并从响应流读取字节。

1. `TextDecoder` 跨分片解码 UTF-8。
2. `SseParser` 按空行拆分事件，请求客户端解析 JSON。
3. 收到 `[DONE]` 或响应流结束后收尾。
4. 用户停止或请求超时时，通过 `AbortController` 中止请求。
