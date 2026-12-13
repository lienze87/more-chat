# Maestro 端到端测试

Flow 位于 `__tests__/e2e/flows`，公共启动流程在 `__tests__/e2e/subflows`；与 Jest 的单元 / 集成测试统一收在 `__tests__` 下。

Maestro 通过 Android 无障碍树驱动应用，直接操作最终安装包，不需要在 App 里引入测试库。相比用 `adb shell input tap/text` 手写坐标，它按 `testID` / 文案定位、自动等待元素出现，并保留失败截图与层级快照，适合覆盖登录后导航、设置联动和真实联网工具流程。

## 环境

- Java 17+，且 `JAVA_HOME` 指向 JDK 17
- 已安装 MoreChat Debug 或 Release 包：`com.morechat.app`
- Android 模拟器或真机（Maestro 当前支持 API 29 / 30 / 31 / 33 / 34）

Windows 安装 Maestro CLI：

1. 从 [Maestro Releases](https://github.com/mobile-dev-inc/Maestro/releases) 下载 `maestro.zip`
2. 解压到 `C:\maestro`，确认存在 `C:\maestro\bin\maestro.bat`
3. 将 `C:\maestro\bin` 加入 `PATH`，或设置 `MAESTRO_BIN` 指向 `maestro.bat`

`scripts/run-maestro.mjs` 会依次查找 `MAESTRO_BIN`、`PATH`、`~/.maestro/bin`、`C:\maestro\bin`，所以项目脚本不依赖当前终端的 PATH。

## 快速开始

1. 启动 Metro 并保持运行：

   ```powershell
   pnpm start --port 8081
   ```

2. 让模拟器通过 USB/ADB 访问 Metro：

   ```powershell
   adb -s 127.0.0.1:16384 reverse tcp:8081 tcp:8081
   ```

3. 安装并启动 Debug 包。首次运行或 JS 变更后，先等待应用加载完成。

4. 运行冒烟测试：

   ```powershell
   pnpm test:e2e
   ```

有多个 ADB 设备时，用 `MAESTRO_DEVICE` 指定序列号：

```powershell
$env:MAESTRO_DEVICE = "127.0.0.1:16384"
pnpm test:e2e
```

## 命令

| 命令                  | 内容                                                      |
| --------------------- | --------------------------------------------------------- |
| `pnpm test:e2e`       | 只跑 `smoke` 标签：导航、设置页与开关状态，不发起模型请求 |
| `pnpm test:e2e:live`  | 只跑 `live` 标签：真实联网搜索、真实 `code_exec` 边界验证 |
| `pnpm test:e2e:all`   | 跑全部 Flow                                               |
| `pnpm test:e2e:watch` | 以 Maestro 连续模式跑冒烟 Flow，适合边改边测              |

Maestro 默认输出在 `~/.maestro/tests`。需要固定目录时加参数：

```powershell
node scripts/run-maestro.mjs test __tests__/e2e/flows --include-tags=smoke --test-output-dir __tests__/e2e/artifacts
```

## Flow 与标签

| 文件                                                                  | 标签    | 覆盖内容                                                           |
| --------------------------------------------------------------------- | ------- | ------------------------------------------------------------------ |
| [smoke.yaml](../__tests__/e2e/flows/smoke.yaml)                       | `smoke` | 冷启动等待、输入区、打开抽屉、设置页、网页工具开关可见             |
| [settings-toggles.yaml](../__tests__/e2e/flows/settings-toggles.yaml) | `smoke` | 联网搜索开关的 checked 状态、关闭/恢复、读取网页默认开启           |
| [web-search-live.yaml](../__tests__/e2e/flows/web-search-live.yaml)   | `live`  | 真实发送问题，等待网页工具过程卡，展开并断言搜索卡片               |
| [code-exec-live.yaml](../__tests__/e2e/flows/code-exec-live.yaml)     | `live`  | 要求模型在 `code_exec` 内调用 `web_search`，断言返回脚本白名单错误 |

`live` Flow 会真实调用 DeepSeek API，并可能触发 Search / Fetch 按成功请求计费。它们要求模拟器里已经保存有效 API Key；Flow 使用 `clearState: false`，不会清空凭据或历史对话。

## 稳定选择器

关键元素都有稳定的 `testID`，Maestro 用 `id` 选择器定位：

| testID                           | 位置                       |
| -------------------------------- | -------------------------- |
| `new-conversation`               | 首页右上角“新建对话”       |
| `open-drawer`                    | 首页左上角“打开对话列表”   |
| `composer-input`                 | 消息输入框                 |
| `composer-send`                  | 发送按钮（空输入时为禁用） |
| `drawer-files`                   | 抽屉底部“文件管理”         |
| `files-library`                  | 文件管理根目录“资料库”     |
| `settings-category-capabilities` | 设置首页“对话能力”         |
| `drawer-settings`                | 抽屉底部“设置”             |
| `settings-web-search`            | 设置页“联网搜索”开关       |
| `settings-read-url`              | 设置页“读取网页”开关       |
| `web-process`                    | 折叠后的网页工具过程容器   |
| `web-tool-web_search`            | 联网搜索工具卡片           |
| `client-tool-code_exec`          | code_exec 工具卡片         |
| `page-back`                      | 页面头部返回按钮           |

新增关键交互时优先补 `testID`，不要把坐标或中文文案写进 Flow；文案只用于断言用户可见结果。

## Debug 包注意事项

- `launchApp` 使用 `stopApp: false`，优先复用已加载的 JS，避免每次测试都重新下载 Debug bundle。
- 如果应用是冷启动，Debug bundler 需要先加载；Flow 用 `extendedWaitUntil` 等待关键元素，首次可把超时调到 60–120 秒。
- Metro 不可用、端口未反向代理时，应用会停在 “Downloading …%”；先确认 Metro 在运行，且 `adb reverse --list` 包含 `tcp:8081`。
- Release 包不依赖 Metro，适合 CI；每次代码变更都需要重新构建 APK。

## CI 建议

当前 CI 只做 JS 检查和 Expo 导出，没有 Android 模拟器任务。接入 CI 时建议：

1. 用 Release APK 避免 Metro 依赖。
2. 在 GitHub Actions 用 `reactivecircus/android-emulator-runner` 启动 API 31/33 模拟器。
3. 只跑 `smoke` 标签；`live` 需要 API Key Secret，且会产生真实费用，按需手动触发。
4. 用 `--format=JUNIT --output=__tests__/e2e/artifacts/junit.xml` 输出报告，并上传失败截图。

## 故障排查

| 现象                   | 处理                                                                    |
| ---------------------- | ----------------------------------------------------------------------- |
| `找不到 Maestro CLI`   | 设置 `MAESTRO_BIN`，或把 `C:\maestro\bin` 加入 PATH                     |
| Maestro 找不到设备     | `adb devices -l` 确认序列号；多设备时设置 `MAESTRO_DEVICE`              |
| 卡在 “Downloading 66%” | 重启 Metro、重新执行 `adb reverse`，再 relaunch 应用                    |
| 断言元素不可见         | 查看 `~/.maestro/tests/<时间>/<flow>/screenshots` 与 `screen-hierarchy` |
| 控制台中文乱码         | Windows 代码页显示问题，不影响 Flow；以截图和报告为准                   |
