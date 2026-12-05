import type {Settings} from '../settings/types';

/**
 * 网页工具能力表。
 *
 * 请求里要声明哪些客户端工具、`<env_info>` 里要告诉模型哪些能力，都从这里
 * 派生；新增网页工具时只改这张表。工具由客户端直接请求 DeepSeek Search /
 * Fetch API，不再走服务端工具声明。
 */
export type WebToolName = 'web_search' | 'web_fetch';

export interface WebToolCapability {
  /** 客户端 function calling 的工具名。 */
  tool: WebToolName;
  /** 设置页对应的开关。 */
  setting: 'webSearch' | 'readUrl';
  /** 写入 `<env_info>` 的可用能力名称。 */
  label: string;
}

export const WEB_TOOL_CAPABILITIES = [
  {tool: 'web_search', setting: 'webSearch', label: '联网搜索'},
  {tool: 'web_fetch', setting: 'readUrl', label: '阅读链接'},
] as const satisfies readonly WebToolCapability[];

/** 当前设置启用的网页工具，顺序与能力表一致。 */
export function enabledWebToolCapabilities(
  settings: Pick<Settings, 'webSearch' | 'readUrl'>,
): WebToolCapability[] {
  return WEB_TOOL_CAPABILITIES.filter(
    capability => settings[capability.setting],
  );
}
