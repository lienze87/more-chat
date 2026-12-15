import {version} from '../../package.json';

/**
 * 版本号唯一来源：package.json。
 * APK 的 versionName 由 plugins/withPackageVersion.js 在 prebuild 时写入，
 * 设置页展示、请求里的 clientVersion 与安装包始终一致。
 */
export const APP_VERSION = version;

export const STORAGE_KEYS = {
  settings: '@morechat/settings/v1',
} as const;

/** 轻提示的展示时长；无法跳转等一次性反馈共用。 */
export const TOAST_DURATION_MS = 2_000;

export const READING = {
  maxNoteChars: 2000,
  maxAnnotationWrites: 32,
  annotationPageSize: 20,
  anchorContext: 48,
  maxDownloadsPerRun: 5,
  maxDownloadBytesPerRun: 15 * 1024 * 1024,
  maxBytes: 5 * 1024 * 1024,
  timeoutMs: 30_000,
  quoteChars: 1500,
  contextChars: 3200,
  blockChars: 3000,
  pageChars: 10000,
  pageBlocks: 32,
  progressDelayMs: 180,
  highlightMs: 2200,
  wideWidth: 900,
  panelRatio: 0.2,
  selectionBar: {topLimit: 64, topOffset: 52},
  scroll: {collapsePx: 32, expandPx: 64, reversalPx: 8, cooldownMs: 300},
  parserVersion: 2,
  mathMaxExpand: 500,
  mathMaxSize: 20,
} as const;

export const MAX_INPUT_LENGTH = 8000;

export const DEFAULT_REFUSAL_MESSAGE =
  '该内容未通过安全检查，请修改提问后重试。';

export const NETWORK_TIMEOUT_MS = 300_000;

/** 设置页从 `/models` 拉取可选模型时的超时与展示上限。 */
export const MODEL_CATALOG_LIMITS = {
  timeoutMs: 15_000,
  maxModels: 50,
} as const;

/** 客户端直连 DeepSeek Search / Fetch 工具 API 的限制与超时。 */
export const WEB_TOOL_LIMITS = {
  maxQueryLength: 128,
  maxUrlLength: 8_192,
  defaultResults: 5,
  maxResults: 10,
  /** 单次网页正文回传上限，避免一次读取占满上下文与事件日志。 */
  maxContentChars: 24_000,
  /** 单个搜索结果的摘要上限，保留足够判断相关性。 */
  maxSummaryChars: 1_000,
  timeoutMs: 30_000,
} as const;

export const CHAT_LIMITS = {
  maxToolRounds: 64,
  maxCallsPerRound: 128,
  streamFlushIntervalMs: 40,
  maxTitleInputLength: 60,
  // 诊断字段来自 provider，持久化和导出前统一截断，避免把任意正文带进日志。
  maxDiagnosticIdLength: 256,
} as const;

export const STREAM_DISPLAY = {
  charactersPerSecond: 110,
  bufferSeconds: 0.4,
  responseRate: 5,
  finishMs: 300,
  waitDelayMs: 300,
  fadeMs: 400,
  blurEm: 0.09,
  shimmerMs: 1600,
} as const;

export const CHAT_SCROLL_BOTTOM_TOLERANCE = 12;

export const JAVASCRIPT_LIMITS = {
  maxCodeLength: 16_000,
  maxToolInputLength: 4_096,
  maxOutputLength: 12_000,
  maxToolCalls: 64,
  maxToolNameLength: 64,
  maxErrorLength: 512,
  timeoutMs: 5_000,
  maxTurnMs: 100,
  maxMemoryBytes: 8 * 1024 * 1024,
  maxStackBytes: 256 * 1024,
  jobsPerBatch: 16,
} as const;

export const WORKSPACE_ROOT = 'workspace';
export const SKILLS_ROOT = 'skills';
/** 文件管理中的论文分区；只用于界面路径，不参与文件读写。 */
export const LIBRARY_ROOT = 'library';
/** 应用内文件根目录；模型工具用 `.` 表示。 */
export const APP_ROOT = '.';

export const FILE_LIMITS = {
  maxPathBytes: 170,
  maxWriteTextBytes: 256 * 1024,
  maxImageOutputCharsPerRun: 4 * 1024 * 1024,
  textPageChars: 16_000,
  maxTailLines: 200,
  directoryPageItems: 100,
  maxWritesPerScript: 16,
  // 单次脚本写入总量，避免一次执行占满应用文档目录。
  maxWriteBytesPerScript: 1024 * 1024,
} as const;

/** 工作区浏览器的展示上限；超出后用搜索缩小范围。 */
export const FILE_BROWSER_LIMITS = {
  maxEntries: 500,
  maxSearchResults: 100,
  searchDebounceMs: 250,
  /** 复制路径等轻提示的展示时长。 */
  noticeMs: 1_600,
} as const;

/** HTML 预览的能力闸门；Android System WebView 低于该版本只展示源码。 */
export const PREVIEW_LIMITS = {
  minChromiumMajor: 110,
  webViewProbeTimeoutMs: 2_000,
  // 给 HTML 一个稳定的 https origin，便于 localStorage / CSP / 相对导航。
  htmlBaseUrl: 'https://morechat.preview/',
} as const;

// JSON 可将单个控制字符编码为 6 个字符，另留出路径和参数字段的空间。
export const WRITE_TOOL_INPUT_LIMIT = FILE_LIMITS.maxWriteTextBytes * 6 + 4_096;

export const FILE_SEARCH_LIMITS = {
  maxQueryLength: 120,
  matchesPerPage: 30,
  filesPerPage: 24,
  scanCharsPerPage: 1_000_000,
  previewChars: 240,
  previewCharsBeforeMatch: 60,
} as const;

export const ASK_USER_LIMITS = {
  maxQuestionLength: 600,
  maxHeaderLength: 24,
  maxOptions: 4,
  maxOptionLabelLength: 80,
  maxOptionDescriptionLength: 240,
  maxCustomAnswerLength: 2_000,
  // score 的档位上限：等距按钮在手机宽度内最多舒适排布 6 档。
  maxScoreLevels: 6,
  // 用户未确认时自动返回“未选择”，让模型继续推进，而不是卡住整轮对话。
  timeoutMs: 60_000,
} as const;

/** SKILL.md frontmatter 的格式限制；文件本身就是 Skill 的唯一事实来源。 */
export const SKILL_LIMITS = {
  maxNameLength: 64,
  maxDescriptionLength: 1024,
} as const;

export const PERSISTENCE_INTERVALS = {
  defaultThrottleMs: 1_500,
  settingsDebounceMs: 300,
} as const;

export const FILE_EXPORT_TIMING = {
  nativeCacheRetentionMs: 24 * 60 * 60 * 1000,
  webObjectUrlRetentionMs: 1_000,
} as const;

export const CONVERSATION_LOG = {
  segmentBytes: 128 * 1024,
  storageName: 'morechat-conversations',
  maxPendingChunks: 1024,
} as const;
