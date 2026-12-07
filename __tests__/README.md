# 测试目录

测试统一在 `__tests__` 下管理，按执行层次分四类：

| 目录           | 类型       | 命令                                     |
| -------------- | ---------- | ---------------------------------------- |
| `unit/`        | 单元测试   | `pnpm test:unit`                         |
| `integration/` | 集成测试   | `pnpm test:integration`                  |
| `e2e/`         | 端到端     | `pnpm test:e2e`（Maestro）               |
| `web/`         | 浏览器交互 | `pnpm test:web`（Playwright + Chromium） |

## 判据

- **unit**：只验证一个模块的内部逻辑；依赖用 mock 或纯数据替身，不组合 store、事件日志与平台适配器。
- **integration**：多个真实模块协同（store、事件日志、仓储、文件系统、Native / 网络适配器），只把平台边界换成内存假件。
- **e2e**：Maestro YAML Flow，驱动已安装的 Android 包，不在 Jest 里执行。
- **web**：Playwright 驱动 `expo export --platform web` 的静态产物，验证只在浏览器里成立的交互
  （弹层可点按、搜索状态、导航）。它跑真实构建产物，因此不进 Jest；`pnpm test:web` 会先导出再测试。

共享假件放在 `support/`，由 unit 与 integration 复用。Jest 只把 `**/*.test.[jt]s?(x)` 当作测试套件（见 [`jest.config.js`](../jest.config.js) 的 `testMatch`）。

## 边界判例

| 测试                                    | 归入        | 理由                                          |
| --------------------------------------- | ----------- | --------------------------------------------- |
| `unit/appFiles.test.ts`                 | unit        | 单模块路径解析，存储用 mock                   |
| `unit/jsonStorage.test.ts`              | unit        | 单个存储适配器，AsyncStorage 用 mock          |
| `unit/conversationProjection.test.ts`   | unit        | `conversationProjection` 的事件投影纯函数     |
| `integration/skillCatalog.test.ts`      | integration | 扫描 SKILL.md 生成目录，跳过格式无效的清单    |
| `integration/webTools.test.ts`          | integration | 请求适配器与工具注册 / 执行链路协同           |
| `integration/checkArchitecture.test.js` | integration | 真实执行架构门禁脚本，校验临时 fixture 的判定 |

跨多模块的行为优先放 `integration`；只有一个模块的分支与边界条件放 `unit`。
