<p align="center">
  <img src="docs/app-icon.png" width="88" height="88" alt="MoreChat 应用图标" />
</p>

<h1 align="center">MoreChat</h1>

<p align="center">面向 Android 的 DeepSeek 聊天客户端，基于 Expo、React Native 和 TypeScript。</p>

## 功能

- **流式对话** · 随时停止生成，展开查看思考过程，阅读 Markdown 回复。
- **联网搜索和网页阅读** · 由 DeepSeek Search / Fetch API 提供，工具卡片中的来源可直接打开。
- **本地会话和文件** · 切换历史对话，浏览助手创建的文件，预览后分享或下载。
- **Skill 扩展** · Skill 是 `skills/<名称>/SKILL.md` 特殊文件，由助手按格式创建和维护。

## 快速开始

Node.js 版本见 [package.json 的 engines](package.json)，pnpm 版本与 [CI 配置](.github/workflows/ci.yml) 保持一致。在项目根目录安装依赖并启动 Web 调试。

```bash
pnpm install
pnpm web
```

打开 `http://localhost:8081`，在 **设置 → 接口与模型** 填入 DeepSeek API Key 并保存。Android 使用系统凭据存储保存 Key。Web 刷新后需重新输入。

### 开发阅读器正文

Metro 启动和导出时会用 Vite 将 [SolidJS 阅读器](reader-web/src/main.tsx) 的脚本和样式内联为单页 HTML。开发时先运行 `pnpm web` 或 `pnpm android`，在另一个终端运行 `pnpm reader:watch`，保存正文源码后会自动重新打包。只构建一次可用 `pnpm reader:build`。生成的 `reader-web/compiled.js` 由 Metro 导入，无需提交。

## Android

本地编译需要 Android SDK 和 JDK。按 [Android 的 JDK 配置说明](https://developer.android.com/build/jdks) 选择与 Gradle 兼容的版本。SDK 与 Build Tools 版本见安装后的 `node_modules/react-native/gradle/libs.versions.toml`，NDK 和 CMake 版本见 [Expo 配置插件](plugins/withAndroidSdkVersions.js)。

```bash
pnpm android        # 生成原生工程并安装到设备或模拟器
pnpm android:build  # 在 build/android/ 生成 release APK
```

`android/` 是 prebuild 生成物。`pnpm android:build` 在目录缺失、版本号或 [配置插件](plugins/withAndroidSdkVersions.js) 写入的 Gradle 属性与当前配置不一致时会先重新生成；需要强制重建时运行 `pnpm prebuild:clean --platform android`。

Release APK 默认使用调试签名，正式发布前需配置发布签名。

## iOS

安装 Xcode、iOS 模拟器和 CocoaPods 后，运行 `pnpm ios`。生成原生工程时，CocoaPods 会下载 iOS `code_exec` 使用的固定版本 QuickJS。

## 开发文档

提交前可运行 `pnpm check`，执行格式、静态分析、架构、类型、依赖和测试检查。

端到端测试使用 Maestro 驱动已安装的 Android 包。启动 Metro 并完成 `adb reverse` 后运行：

```bash
pnpm test:e2e        # 冒烟：导航与设置，不发真实请求
pnpm test:e2e:live   # 真实联网搜索与 code_exec 边界
```

环境、Flow 与排查方式见 [Maestro 端到端测试](docs/E2E_TESTING.md)。

- [架构说明](docs/ARCHITECTURE.md)
- [DeepSeek API 集成](docs/DEEPSEEK_INTEGRATION.md)
- [Maestro 端到端测试](docs/E2E_TESTING.md)
- [UI 设计系统](docs/UI_SYSTEM.md)
- [贡献指南与提交检查](docs/CONTRIBUTING.md)
