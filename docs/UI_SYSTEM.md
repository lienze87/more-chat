# UI 设计系统

目标：聊天、文件与设置在浅色、深色、移动端与桌面浏览器上使用
同一套间距、字号、圆角、图标与交互反馈；页面不写「一次性的魔法数字」。

```text
theme/tokens.ts     设计令牌：颜色 / 间距 / 圆角 / 字号 / 图标尺寸 / 控件高度
theme/ThemeProvider 根据系统配色与设置生成主题对象，useTheme() 读取
primitives/         基础组件（按钮、卡片、输入框、对话框…），只依赖令牌
components/         业务组件，由基础组件拼装
screens/            页面，由组件 + 布局容器拼装
```

## 技术选型

| 领域 | 方案                             | 说明                                                                                                     |
| ---- | -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 图标 | `@expo/vector-icons`（Ionicons） | Expo 官方图标库，无需额外原生模块，Expo Go / Web 均可用                                                  |
| 组件 | 仓库内的 `src/ui/primitives`     | 没有引入重量级 UI Kit：项目已有完整主题与品牌色，第三方 Kit 会带来第二套主题系统与样式覆盖成本           |
| 弹层 | RN Primitives                    | 对话框用 `@rn-primitives/dialog` 承载挂载与原生返回键；Web 端改用 `Modal`，避免与抽屉的 `Modal` 层级冲突 |
| 菜单 | RN Primitives                    | 下拉菜单复用定位、关闭与无障碍交互，颜色和间距沿用项目令牌                                               |
| 字体 | 系统字体                         | 不打包自定义字体，减少包体积与首屏闪烁                                                                   |

图标通过语义名映射，业务代码不直接写 Ionicons 名称：

```tsx
// src/ui/primitives/Icon.tsx
export const ICONS = {
  back: 'chevron-back',
  settings: 'settings-outline',
  spark: 'sparkles',
  // …
};
```

新增图标：在 `ICONS` 里加一条语义名 → Ionicons 名称，再在组件里 `<Icon name="xxx" />`。
需要换图标集时只改这一个文件。

## 令牌

具体数值由 [主题令牌](../src/ui/theme/tokens.ts) 定义。组件从主题读取数值。

- **间距**使用 `theme.spacing`，常规页面横向留白用 `lg`。
- **圆角**按组件用途选择。输入框和按钮用 `md`，卡片用 `lg`，弹窗用 `xl`，胶囊用 `pill`。
- **字号**通过 `AppText` 的 `variant` 选择。正文用 `body`，页面标题用 `title`，辅助说明用 `footnote`。
- **图标与触控**分别使用 `theme.iconSize` 和 `theme.controlSize.touch`。发送图标的实色圆底使用 `theme.controlSize.compactCircle`；空状态插画用 `theme.iconSize.hero`（44），不参与按钮 / 列表的图标选型。
- **输入框底色**用 `theme.colors.field` 与 `theme.colors.fieldFocused`，两者在深色主题下也必须「聚焦更亮」，不要直接复用 surface / surfaceMuted。
- **动效**统一用 `react-native-reanimated`，时长与曲线从 [主题令牌](../src/ui/theme/tokens.ts) 的 `motion` 取：进入用 `duration.enter`、退出用 `duration.exit`，按压和箭头用 `duration.quick`，缓动统一 `easeOut`。组件里不要另写时长或曲线，也不再用 RN 自带的 `Animated`。

### 颜色

语义色板分为：背景 / 表面 / 边框 / 文字三级 / 强调色 / 状态色（危险、警告）
/ 代码块 / 引用 / 遮罩 / 输入框 / 阴影。浅色与深色各自一份，页面只用语义名：

```tsx
<AppText tone="secondary">…</AppText>
<Icon name="spark" tone="accent" />
```

## 基础组件

| 组件                                      | 说明                                                         |
| ----------------------------------------- | ------------------------------------------------------------ |
| `AppText`                                 | 统一文本：`variant`（字号阶梯）+ `tone`（语义色）            |
| `Button`                                  | 五种语义变体，支持图标。`plain` 用于轻量文字操作             |
| `IconButton`                              | 提供透明和紧凑实色圆底，强制提供 `accessibilityLabel`        |
| `Card`                                    | 容器：surface / muted / accent / danger，可携带 `onPress`    |
| `Divider`                                 | 1px 分割线，支持缩进                                         |
| `TextField`                               | 输入框：聚焦高亮、标签、说明、右侧附加控件                   |
| `SearchField`                             | 文件管理（资料库页除外）与标注共用，清除关键词后保持输入焦点 |
| `SegmentedControl`                        | 分段控件，选中态用表面色浮起                                 |
| `Toggle`                                  | 自绘开关（RNW 的 `Switch` 颜色不受控）                       |
| `ListRow`                                 | 设置行：标题 + 说明 + 右侧控件，整行可点                     |
| `EmptyState`                              | 空状态：标题、说明与可选操作                                 |
| `Dialog` / `DialogHost`                   | 应用内确认框、输入框与操作菜单，见下                         |
| `InlineNotice`                            | 列表上方的持续提示，用于需要在原位置保留的说明               |
| `ToastHost` / `showToast`                 | 底部轻提示，用于复制、保存等一次性反馈，不拦截触摸           |
| `Screen` / `ContentColumn` / `PageHeader` | 页面骨架：安全区、内容列、统一头部                           |
| `SidePage`                                | 从右侧滑入的整页容器，阅读器的侧页共用                       |

## 页面与搜索

- `PageHeader` 根据右侧操作区宽度为左侧预留空间，短标题居中。空间不足时优先保留返回和操作按钮，标题单行截断。
- 文件管理根目录、工作区和技能页与「标注」使用 `SearchField`。清除按钮只清空关键词，保留当前页面和筛选条件。文件页另有关闭搜索入口，用于回到原目录。
- 分段控件的选中区域与外框保持同心，内圆角取外圆角减去内边距。颜色选项使用固定大小的圆形色块和勾选标记，选中后不改变布局。
- 「标注」页的筛选按钮与搜索框并排，位于其右侧；按钮固定显示「筛选」或「收起」，不随条件数量改变宽度，启用筛选时用强调色标示。标注条目点按定位原文，条目下方靠右平铺「追问」「编辑」「删除」，不提供展开菜单。

## 阅读器组件

文件管理中的 Markdown 和论文使用[独立预览](../src/ui/components/reading/ReaderPreview.tsx)。顶部提供返回，Markdown 另有源文本和文件操作。底部以悬浮圆钮提供退出、标注和目录：退出靠左，标注和目录靠右，与协作模式的阅读导航一致。独立预览只读，不进入协作。选文可复制或标注，批注不显示追问。独立预览与协作模式共用 H5 正文视口。

从对话打开文档后使用以下布局。

- [ReadingLayout](../src/ui/components/reading/ReadingLayout.tsx) 负责正文和对话的布局。窄屏对话覆盖在固定尺寸的正文视口上，只按面板高度扣除遮挡范围；悬浮操作栏不参与裁剪，正文延伸到面板上缘。全屏对话时，正文从触摸和读屏导航中隐藏。
- 窄屏面板收起时保留一条常驻输入栏，点它展开半屏并聚焦输入。面板顶部用外阴影与正文分隔。宽屏默认左右并排，右栏是当前对话。
- [ReadingBar](../src/ui/components/reading/ReadingBar.tsx) 中的摘录紧邻输入框。选文后的紧凑工具条浮在选文上方，只显示复制、标注和翻译；标注打开编辑页，空文字保存为高亮。原生 WebView 的选中菜单通过 `menuItems={[]}` 抑制，Web 端保留系统菜单。
- [阅读导航](../src/ui/components/reading/ReaderNavigation.tsx) 的目录按钮打开 [ReaderContents](../src/ui/components/reading/ReaderContents.tsx) 独立页面，完整列出当前版本的章节；返回时保留正文位置，点章节跳转到对应位置。没有标题的文档以文档标题作为唯一条目。阅读页只保留标注和目录入口，设置和文件管理从侧边栏进入。
- 窄屏底部只保留关闭、标注和目录三个白底圆钮：关闭靠左，标注和目录靠右；图标 16（宽屏顶栏 20），32 的圆钮承载白底、边框和阴影，触控区域保持 48。
- [正文组件](../reader-web/src/components/Document.tsx) 使用 SolidJS 组织插图、段落、批注和讨论入口。[文本渲染](../reader-web/src/dom/text.ts) 用原生 DOM 创建正文和 MathML，保留未修改段落的文本节点。高亮边界不能拆开行内公式，选区偏移按原文文本计算。讨论用正文左缘的圆点 + 条数表示，绝对定位、不参与正文流；批注与操作按钮不计入正文。
- 标注页、目录页和 AI 修改标注确认页共用 [ReaderSidePage](../src/ui/components/reading/ReaderSidePage.tsx)：从右侧滑入、顶部固定返回键。

## 导航和设置

聊天顶栏保留侧边栏入口、会话标题和新建对话。侧边栏底部依次展示文件管理和设置。文件管理根目录与工作区、技能平级列出资料库，资料库的最近阅读和其他论文不重复。资料库页不提供检索入口；文件管理根目录的搜索按文件名、技能名和论文名筛选，结果包含论文。阅读导航的标注和目录页都从右侧滑入，不设设置按钮；宽屏在顶栏提供同一组图标。标注条目点按定位，操作直接平铺。

设置首页列出接口与模型、对话能力、用户信息、自定义指令、外观、阅读器配置、数据管理和关于。各分类使用同一导航栈，返回时回到入口页面。「阅读器配置」集中保存行内批注、插图和讨论入口的显示方式，对所有文档生效。

## 模型选择

「接口与模型」中的「模型」行点按后在页面内展开，不再弹对话框：请求 DeepSeek 的
`GET /models` 接口（`adapters/api/modelsClient`，按 Base URL + API Key 缓存）后
显示单选列表，当前项用圆点与强调色标记；接口未列出的当前模型会补在列表首位。
加载中显示「正在获取模型列表…」，失败在展开区内显示错误与「重试」按钮。

列表下方是「自定义模型」输入框，填写接口返回之外的标识，保存后用于下一次对话。
行尾的展开箭头随状态旋转，再次点按模型行收起。

## 操作菜单

文件操作菜单只保留分享、复制路径、重命名和删除；打开文件走列表行本身的点按。
菜单项的文字与图标作为一组居中显示，勾选浮在行尾，不参与文字排版。

## 对话框

`react-native-web` 上的 `Alert.alert` 是空实现，因此确认框与操作菜单统一在应用内
渲染，复用同一套交互。

```tsx
import {showAlert} from '../primitives/dialogStore';

showAlert('删除对话', '该对话将被永久删除。', [
  {text: '取消', style: 'cancel'},
  {text: '删除', style: 'destructive', onPress: () => deleteConversation(id)},
]);
```

- 1 个按钮 → 提示框；2 个 → 确认框（取消在左，主操作在右，危险操作用红色）。
- 3 个及以上按钮 → 纵向操作菜单（标题与操作项都居中，危险项红色，取消单独分隔）。
- `openPrompt` 复用同一队列渲染单行输入（重命名等），背景点击等同取消；键盘弹起时卡片整体上移到键盘上方。
- `showAlert` 与 `openActionMenu` 写入同一个 `useDialogStore` 队列，支持「菜单 →
  二次确认」的串联。
- 空白区域可点击关闭，卡片内部点击不会误触关闭。

`DialogHost` 在 `AppRoot` 中挂载一次即可。渲染容器分两端：

- 原生：`@rn-primitives/dialog` 的 `Root` / `Portal` / `Content`，提供读屏模态语义与返回键关闭。
- Web：`Modal`（`transparent`）渲染，避免与抽屉同样使用 `Modal` 时的层级和 pointer-events 冲突；`Esc` 由 `DialogHost` 自己监听。

## 文件页布局

文件页在页面标题栏下方显示面包屑，有条目时显示数量。点击面包屑任意层级可
直接跳转。列表固定为文件夹优先、名称升序，不提供排序切换；需要缩小范围时用搜索。
资料库页不提供搜索入口，搜索仍在文件管理根目录发起。

搜索是叠加在浏览之上的独立视图：进入后关键词为空时不发请求，只显示输入提示；
输入停止 `FILE_BROWSER_LIMITS.searchDebounceMs` 后才发起查询，换关键词期间保留上一批结果；
退出搜索回到进入前的目录。
刷新通过下拉手势完成，刷新期间保留当前列表直到新结果返回。目录超过
`FILE_BROWSER_LIMITS.maxEntries` 项时，按上述顺序取前若干项。递归删除会在用户确认后复核
文件清单，清单发生变化时请用户重新确认。

## 文件操作菜单

文件预览中的分享、复制路径等低频操作入口放在页面头部右侧，点击后用
`openActionMenu` 打开纵向菜单：标题与操作项居中，操作项使用小图标和整行触控区，
底部单独分隔「取消」。点击遮罩、取消或任一操作项都会收起。

```tsx
openActionMenu(
  '文件操作',
  [
    {text: exportLabel, icon: 'share', onPress: share},
    {text: '复制路径', icon: 'link', onPress: copyPath},
  ],
  {message: path},
);
```

## Web 适配

- `ContentColumn` 用 `layout.contentMaxWidth` 限制内容宽度，桌面浏览器中居中显示，避免长文本铺满
  屏幕。
- `PageHeader` 与 `DialogHost` 全宽渲染，内容列在其内部居中。
- HTML 预览在 Web 端使用不带 `allow-same-origin` 的 sandbox iframe；原生端使用
  `react-native-webview`，两端都允许预览内容访问网络。HTML 文档默认使用浅色画布，
  预览页工具栏跟随应用主题。
- `react-native-web` 的 `RefreshControl` 是空实现，Web 端文件页在标题栏提供刷新图标，
  作为移动端下拉刷新的等价入口。
- 可点击元素在 Web 上补 `cursor: pointer`（`primitives/interaction.ts`），并禁用
  文本选中。
- 输入框在 Web 上关闭浏览器默认焦点环（`webInputOutline`），聚焦状态由组件自己的
  主题色描边表达；原生端不受影响。

## 新增页面清单

1. 用 `Screen` + `PageHeader` 搭骨架，内容放进 `ContentColumn`。
2. 文本一律用 `AppText`，颜色用 `tone`，不要写死 `#RGB`。
3. 间距 / 圆角 / 字号从 `theme` 取，不写魔法数字。
4. 图标从 `Icon` 的语义名里选；缺图标就先补 `ICONS` 映射。
5. 需要新交互模式时先看 `primitives` 是否已有；没有就新增基础组件，而不是在页面里
   拼样式。
6. 用 `pnpm web` 在 390×844 与桌面宽度各看一遍，浅色 / 深色都确认。
