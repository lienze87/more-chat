# 对话事件日志

会话 raw event JSONL 是 MoreChat 对话的唯一持久化来源。聊天记录、DeepSeek
对话历史、中断恢复和诊断导出都使用已提交事件。每个会话的日志包含正文、思考和工具
内容，存放在应用本地。对话菜单里的诊断导出只包含运行元数据。

## 事件与存储

每行包含 `schemaVersion`、`conversationId`、`position`、`occurredAt` 和
`payload`。位置从 1 开始递增。生成事件用 `runId` 关联，模型和工具事件另带从 0
开始的 `round`。时间用于展示与计算，位置决定重放顺序。

| 事件                                                | 记录内容                                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `conversation.created`                              | 会话创建时的初始标题和创建时间                                                                   |
| `conversation.title.updated`                        | 独立标题事件：首轮兜底标题、模型标题或用户手动标题，带 `titleSource`                             |
| `conversation.cleared`、`conversation.deleted`      | 清空的新根事件，或待清理的删除标记                                                               |
| `run.started`                                       | 助手消息 ID、模型、应用版本、平台。发送时带用户正文及发送时元数据，重试和重新生成时带目标回复 ID |
| `model.started`、`model.delta_batch`、`model.ended` | 模型子轮次、带采集时间的解析后增量、结束原因、耗时、请求 ID、错误码及用量                        |
| `tool.started`、`tool.ended`                        | 执行的工具调用、耗时、结果或错误。中断时可能为 `unknown`                                         |
| `run.ended`                                         | 尝试的结果，包括 `complete`、`error`、`refused`、`aborted` 和 `interrupted`                      |

- Android 和 iOS 使用应用私有目录 `morechat-conversations/`。Web 使用同名
  IndexedDB 数据库里的 `segments` store。
- 分段名为 `<conversationId>.<首事件位置>.jsonl`。分段大小与流式缓冲设置见
  [`appConfig.ts`](../src/config/appConfig.ts)。单条事件超过分段目标时独占分段。
- `run.started` 提交成功后发起生成。流式增量按批提交后显示，工具开始事件提交后
  执行，工具结果提交后继续下一轮。原生写入完成以文件 API 返回并关闭句柄为准。
- Web 用 Web Locks 分配写入权。未拿到锁或浏览器缺少 Web Locks 的页面以只读方式启动。
- 本次从快照存储切换到事件日志不做数据迁移，升级后从空会话开始；当前只写入并读取
  版本 1。启动时遇到不支持的 `schemaVersion` 会直接丢弃该会话日志，而不是标记为损坏。

标题只由 `conversation.title.updated` 回显，投影不再从用户正文或助手消息里推导标题。
首轮发送先提交兜底标题，模型返回 `delta.title` 后提交自动标题，手动重命名提交用户标题。

契约以 [`conversationEvent.ts`](../src/domain/chat/conversationEvent.ts) 为准。

## 恢复和清理

启动读取带换行的已提交记录，校验 schema、会话 ID、位置和生命周期。未换行尾部
视为未提交，继续写入时使用新分段。若撕裂发生在分段的第一行，重写该位置前会删除
该分段的未提交字节。分段读取异常与文件缺失同样按 `missing` 处理，保留其他分段的
可信前缀。若整个日志没有任何可确认事件（例如只剩中间分段），纯未提交尾部在可写端
直接清理；位置断裂或读取失败时保留原始分段，并列出“无法读取的对话”空会话，供用户
删除（只读端只能展示），避免误删可能仍可恢复的后续分段。

持有写入权的应用启动时从有效日志补记中断终态，顺序为工具、模型、运行。重复加载
已恢复的会话不会再补记。工具开始后若结果未知，恢复只标记中断，历史工具和请求
均不会重新执行。位置断裂或已提交行无效时只显示可信前缀并暂停该会话的写入，但仍
允许清空或删除：这两个操作会开启新的根分段，不依赖损坏的旧前缀。只读页面、损坏
日志或写入失败时，内存投影也会把未闭合运行收尾为 `aborted`，不会永久停在
`streaming`；retry 的旧回答按与补记终态相同的方式恢复。

清空和删除均在现有所有分段之后写入新根，日志损坏时位置可能跳过被舍弃的分段。
清空提交空历史，保留会话 ID 和标题，然后移除旧分段。删除先提交删除标记，再移除
该会话的其他分段，最后移除标记。应用退出导致清理未完成时，启动会从已提交的标记继续
清理；清理失败只记录告警，不把已经完成的清空/删除报成失败。清空全部使用平台级
清空（原生删除会话目录，Web 清空 IndexedDB store），避免逐文件删除只完成一半留下
无根日志。

## 导出运行轨迹

从会话抽屉的「更多操作」选择「导出诊断日志」。导出的首行为
`journal.export.conversation`，其余行是该会话的运行、模型和工具元数据，以及
读取问题 `journal.issue`。导出包含 ID、状态、耗时、用量和错误码（ID 与错误码在
写入前会归一化为短字符串），正文、标题、思考内容、工具参数或结果及用户可见错误原文
留在本地会话日志中。

```jsonl
{"type":"journal.export.conversation","schemaVersion":1,"conversationId":"conv_ab12","exportedAt":1764300000000,"appVersion":"0.4.0","events":1}
{"schemaVersion":1,"conversationId":"conv_ab12","position":2,"occurredAt":1764290000100,"payload":{"type":"run.started","runId":"run_ab12","assistantId":"msg_ab12","operation":"send","model":"deepseek-flash","appVersion":"0.4.0","platform":"android"}}
{"type":"journal.issue","position":3,"reason":"uncommitted"}
```

读取问题的 `reason` 包括 `missing`、`uncommitted`、`invalid`、`order`、`version` 和
`lifecycle`，依次表示分段不可读、尾部未提交、事件无效、位置或归属不一致、
`schemaVersion` 不支持及生命周期冲突；问题会尽量带上 `segment` 和 `line` 便于定位，
`lifecycle` 可能没有分段信息。
诊断导出为只读操作。

## 验证

```bash
pnpm test --runInBand __tests__/integration/conversationLog.test.ts \
  __tests__/integration/chatStore.test.ts \
  __tests__/integration/chatEngine.test.ts \
  __tests__/integration/chatEngine.persistence.test.ts \
  __tests__/integration/chatRun.test.ts \
  __tests__/unit/conversationProjection.test.ts \
  __tests__/integration/chatReadOnly.test.ts
pnpm check
pnpm export:android
pnpm export:web
```

在真机上生成含客户端工具的回复，生成期间强制停止应用。重启后检查已显示的内容、
工具中断状态和诊断终态，再重启一次确认没有重复补记。Web 打开第二个标签页，检查
历史可读，发送和清理操作会提示只读。
