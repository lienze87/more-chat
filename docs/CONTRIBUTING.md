# 代码规范与提交检查

本地 Git hooks 按提交和推送阶段运行检查。[CI](../.github/workflows/ci.yml) 运行全仓库的格式、静态分析、架构、类型和测试检查，并通过 Expo 导出验证 Android 和 Web 的模块图。

## 本地检查

```bash
pnpm check          # format:check + lint + arch + typecheck + knip + test，一次跑完全部
pnpm format         # 用 oxfmt 格式化整个仓库
pnpm arch           # 检查循环依赖与分层倒置
pnpm knip           # 检查未使用的文件 / 导出 / 依赖
pnpm lint:staged    # 只检查已暂存的文件（pre-commit 内部调用）
```

| 命令                    | 作用                                                             |
| ----------------------- | ---------------------------------------------------------------- |
| `pnpm format`           | oxfmt 写入格式化结果                                             |
| `pnpm format:check`     | 只检查不改写，CI 使用                                            |
| `pnpm lint`             | oxlint（correctness + React / TS / import / a11y）               |
| `pnpm arch`             | 循环依赖与分层倒置（`scripts/check-architecture.mjs`）           |
| `pnpm typecheck`        | `tsc --noEmit` 全量类型检查                                      |
| `pnpm knip`             | 未使用的文件、导出、类型与依赖（配置见 `knip.jsonc`）            |
| `pnpm test`             | 全部 Jest 测试（`unit` + `integration`）                         |
| `pnpm test:unit`        | 只跑 `__tests__/unit`                                            |
| `pnpm test:integration` | 只跑 `__tests__/integration`                                     |
| `pnpm check`            | 串联前六项：format:check + lint + arch + typecheck + knip + test |

## 测试布局

测试统一放在 [`__tests__`](../__tests__/README.md) 下，按执行层次分三类：

| 目录                    | 类型     | 判据                                                                                               |
| ----------------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `__tests__/unit`        | 单元测试 | 只验证一个模块的内部逻辑，依赖用 mock 或纯数据替换                                                 |
| `__tests__/integration` | 集成测试 | 多个真实模块协同（store、事件日志、仓储、文件系统、Native / 网络适配器），只把平台边界换成内存假件 |
| `__tests__/e2e`         | 端到端   | Maestro YAML Flow，驱动已安装的应用，不参与 Jest                                                   |

- 共享假件放在 `__tests__/support`，供 unit 与 integration 复用。
- Jest 只把 `__tests__/**/*.test.[jt]s?(x)` 当作测试套件；新增测试按上表选目录。
- 跨多模块的行为优先写到 `integration`，纯函数与单模块分支写到 `unit`。
- E2E 的环境、标签与排查见 [Maestro 端到端测试](E2E_TESTING.md)。

## Git hooks（husky）

`pnpm install` 会自动执行 `prepare` 脚本安装 hooks（`.husky/_` 由 husky 生成，
已被 gitignore）。

| 钩子         | 执行内容      | 作用                                                            |
| ------------ | ------------- | --------------------------------------------------------------- |
| `pre-commit` | `lint-staged` | 对暂存文件跑 `oxfmt --write` + `oxlint --fix`，并把修改重新暂存 |
| `commit-msg` | `commitlint`  | 校验提交信息是否符合约定式提交                                  |
| `pre-push`   | `typecheck`   | 推送前做一次全量类型检查                                        |

暂存文件的匹配范围和处理命令见 [package.json 的 `lint-staged` 配置](../package.json)。

## 工具配置

- `.oxlintrc.json`：启用的插件（eslint / react / typescript / import / jsx-a11y 等）、
  规则级别与忽略目录。默认只把 correctness 设为 error，suspicious / perf 为 warn。
- `scripts/check-architecture.mjs`：复用 TypeScript 解析器的架构门禁，规则表见
  `docs/ARCHITECTURE.md` 的「架构门禁」一节。新增分层规则时改这一个文件。
- `.oxfmtrc.json`：由原 Prettier 配置迁移而来，保持单引号、无括号内空格、80 列。
  `ignorePatterns` 已包含构建产物、锁文件、图片与 `.agents` 技能目录。
- 以下规则按运行时或场景显式关闭，改动前先确认约束仍成立：
  - `unicorn/no-array-sort`：列表可以原地排序刚创建的数组；
  - `eslint/no-await-in-loop`：会话日志的分段写入、清理和恢复需要按顺序串行执行；
  - `react/no-array-index-key`：消息时间线按位置生成、无稳定 id；
  - `jsx-a11y/no-autofocus`：重命名弹窗需要自动聚焦输入框。

## 常见问题

- **提示 `husky - pre-commit script failed`**：先看是哪个文件报了 oxlint 错误；
  修复后重新 `git add` 再提交。
- **新克隆的仓库 hooks 不生效**：执行一次 `pnpm install`（或 `pnpm exec husky`）。
- **Windows 下 hooks 报 `command not found`**：确认 `pnpm` 在 PATH 中；hooks 里
  使用的是 `pnpm exec`，不依赖全局安装的 husky。

## 提交信息规范（Conventional Commits）

格式：

```text
<type>(<scope>): <subject>

[body]

[footer]
```

`scope` 可选，`subject` 用中文或英文均可（`subject-case` 已关闭）。

| type       | 用途                         |
| ---------- | ---------------------------- |
| `feat`     | 新功能                       |
| `fix`      | 缺陷修复                     |
| `docs`     | 文档                         |
| `style`    | 只改格式（不影响逻辑）       |
| `refactor` | 重构（不是新功能也不是修复） |
| `perf`     | 性能优化                     |
| `test`     | 测试                         |
| `build`    | 构建 / 依赖                  |
| `ci`       | CI 配置                      |
| `chore`    | 杂项                         |
| `revert`   | 回滚                         |

示例：

```text
feat(ui): 统一设计令牌并引入 Ionicons 图标库

- 新增 src/ui/primitives 基础组件
- 页面改用 AppText / Card / Button 等组件
```

```text
fix(chat): 操作菜单里点击危险操作后对话框无法继续

dismiss 在回调执行前就把队列清空了，导致二次确认弹窗被丢弃。
```

校验命令：

```bash
pnpm commitlint              # 读取 .git/COMMIT_EDITMSG
echo "docs: 补充提交规范" | pnpm exec commitlint   # 直接校验一段文本
```

## 依赖规范

- 新增运行时依赖前先确认现有能力是否足够。依赖 Expo Go 未内置的原生代码时，使用开发构建。
- 先用 `pnpm exec expo install <pkg>` 安装 Expo 生态包，它会挑选与项目当前 Expo SDK 兼容的
  版本。
- 新增依赖后提交更新后的 `pnpm-lock.yaml`；CI 使用 `--frozen-lockfile` 安装。
