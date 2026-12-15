# AGENTS.md

MoreChat 是使用 TypeScript、React Native 和 Expo 构建的单包应用，Android 是主要目标，Web 用于调试。当前实现以源码为准，命令以 [`package.json`](package.json) 为准，构建与检查环境以 [CI 配置](.github/workflows/ci.yml) 和 [README](README.md) 为准。

## 工作流程

1. 编辑前运行 `git status --short`，检查涉及的文件和已有 diff。需要跨模块修改时，先说明改动范围、关键假设和验证方式。任务范围存在实质歧义时，先与用户确认。
2. 沿现有模块边界做最小改动。修改命令、工具或持久化契约时，先查调用方，并检查旧数据和回放路径是否仍可用。
3. 从最小有效验证开始，并按影响扩大范围。交付时说明实际通过、失败和未完成的检查。

## 工作树与 Git

- 默认视已有改动和工作期间出现的其他改动为用户所有。保留这些改动，避开无关文件。遇到无法绕开的重叠改动时，说明冲突并请用户处理。
- 修改完成后把改动留在工作区，等待用户审查。只有在用户明确要求时才暂存、提交或推送，并核对所选文件和片段。
- `git reset --hard`、`git checkout --` 等可能丢弃改动的操作需要用户明确授权。请求有歧义时先确认。
- 用户要求提交时，遵循 [提交规范与 Git hooks](docs/CONTRIBUTING.md)。`pre-commit` 会修复并重新暂存文件，部分暂存时在提交前后核对片段。保留正常钩子流程。遇到环境限制时，明确记录受影响的检查。

## 按任务查阅

- **界面、交互或主题**。修改前读 [DESIGN.md](DESIGN.md) 和 [UI 系统](docs/UI_SYSTEM.md)，优先复用 `src/ui/primitives` 与主题令牌，按设计规范验证受影响状态。
- **阅读器正文**。[reader-web/src](reader-web/src) 使用 SolidJS 和独立 TSX 配置，`components/` 放正文组件，`dom/` 处理文本、选区和视口，`bridge/` 通过[共享协议](src/ui/components/reading/readerProtocol.ts)与宿主通信，`styles/` 放样式。Metro 自动构建，开发时另开 `pnpm reader:watch`。用 `pnpm reader:build` 单独打包，`pnpm typecheck` 覆盖宿主和正文，交互用 `pnpm test:web reading.spec.ts annotations.spec.ts markdown.spec.ts library.spec.ts` 验证。
- **分层、会话、工具执行或持久化**。先读 [架构说明](docs/ARCHITECTURE.md)，再从 `src/features` 追踪状态与编排，从 `src/adapters` 核对协议、存储和平台实现。会话事件与恢复契约见 [对话事件日志](docs/DIAGNOSTICS.md)。分层规则以 [`scripts/check-architecture.mjs`](scripts/check-architecture.mjs) 为准。
- **DeepSeek 请求、流式事件或工具回传**。先读 [DeepSeek 集成说明](docs/DEEPSEEK_INTEGRATION.md)，再核对请求构造、事件归并和历史回放的实现。
- **运行限额和默认时序**。以 [`src/config/appConfig.ts`](src/config/appConfig.ts) 为准。工具描述、错误提示及表单约束复用对应配置。
- **原生构建或平台配置**。先读 [README 的构建说明](README.md)，再核对 [`app.json`](app.json) 和 `plugins/`。`android/` 与 `ios/` 由 Expo Prebuild 生成，持久配置写在生成源中。

## 编辑指南

- 项目中的配置项常量，应在[appConfig.ts](src/config/appConfig.ts)中集中维护。
- 仅添加必要注释，不重复说明代码本身已包含的信息。

## 开发与验证

- 使用 Node.js 与 pnpm 执行仓库脚本。Node.js 最低版本见 `package.json` 的 `engines`，pnpm 版本与 CI 对齐。
- **pnpm 依赖发布日期校验**。CI 执行 `pnpm install --frozen-lockfile` 时若报 `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`，先核对日志中的包名、版本、发布时间和 `minimumReleaseAge` 截止时间。当前保护期为 24 小时，本地安装成功也可能在 CI 被拒绝。
  - 可以等待时，保护期结束后重跑 CI。需要立即修复时，在 [pnpm-workspace.yaml](pnpm-workspace.yaml) 的 `overrides` 中锁定已过保护期的兼容版本，注释说明原因。直接依赖在 `package.json` 中保留包含该版本的兼容范围，不关闭或缩短保护期。
  - 用与 CI 一致的 pnpm 执行 `pnpm install --lockfile-only` 更新锁文件，核对依赖变更，再运行 `pnpm install --frozen-lockfile` 验证。下次升级时检查是否可以移除临时锁定。
- 文档改动用 `git diff --check` 与 `pnpm exec oxfmt --check <文件>` 验证，并核对新增的相对链接。
- 测试统一放在 `__tests__`：`unit/` 单元、`integration/` 集成、`e2e/` Maestro Flow、`web/` Playwright。单点行为改动运行 `pnpm test --runInBand <测试文件>`，按类型跑用 `pnpm test:unit` 或 `pnpm test:integration`；跨模块改动按需执行 `pnpm arch`、`pnpm typecheck` 或完整的 `pnpm check`。
- 端到端测试使用 [Maestro](docs/E2E_TESTING.md)：`pnpm test:e2e` 跑冒烟 Flow，`pnpm test:e2e:live` 会发起真实 DeepSeek 请求。改关键交互时同步补 `testID` 与 `__tests__/e2e/flows`。
- 浏览器交互用 [Playwright](https://playwright.dev)：`pnpm test:web` 先 `expo export --platform web` 再用 Chromium 驱动静态产物，用于验证只在 Web 成立的交互（弹层点击、搜索状态、导航）。用例放 `__tests__/web/*.spec.ts`，不进 Jest。本机 Playwright 版本为 `1.63.0`，与已缓存的 chromium 1243 对齐；换机器需先执行 `pnpm exec playwright install chromium`。
- [CI](.github/workflows/ci.yml) 执行 Android 和 Web 的 Expo 导出。改动 Metro、运行时依赖或平台适配时，先在本地导出受影响的平台。需要确认设备行为时执行真机或模拟器验证，并在交付时区分导出与设备实测。
- `typecheck` 等短检查约 30 秒没有有效进展时，确认进程状态并停止挂起的命令。记录命令和未验证项，继续完成可运行的针对性检查。以退出状态判断已完成检查的结果。

## 何时更新本文件

工作流、验证入口或模块边界变化时，同步更新这里受影响的约定。
