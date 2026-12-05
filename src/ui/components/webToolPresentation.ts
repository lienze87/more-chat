import type {WebToolName} from '../../domain/chat/capabilities';
import type {ClientToolCall} from '../../domain/chat/types';
import {parseToolArguments} from '../../domain/chat/toolCall';
import {hostOf} from '../../utils/url';

/**
 * 网页工具的展示派生：搜索词、网页标题、来源列表与过程摘要。
 *
 * 工具调用参数与结果是模型侧 JSON，界面上只取需要的字段，并容忍不完整数据。
 */

export interface WebToolSource {
  title: string;
  url: string;
  siteName?: string;
}

export interface WebToolPresentation {
  title: string;
  detail?: string;
  sources: WebToolSource[];
}

export function isWebTool(name: string): name is WebToolName {
  return name === 'web_search' || name === 'web_fetch';
}

function resultRecord(
  call: ClientToolCall,
): Record<string, unknown> | undefined {
  if (!call.result) return undefined;
  try {
    const value: unknown = JSON.parse(call.result);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function searchSources(result: Record<string, unknown> | undefined) {
  if (!Array.isArray(result?.results)) return [];
  const sources: WebToolSource[] = [];
  for (const item of result.results) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.url !== 'string' || !record.url) continue;
    sources.push({
      title:
        typeof record.title === 'string' && record.title
          ? record.title
          : record.url,
      url: record.url,
      ...(typeof record.site_name === 'string' && record.site_name
        ? {siteName: record.site_name}
        : {}),
    });
  }
  return sources;
}

/** 单个网页工具卡片的标题、一行说明与来源。 */
export function presentWebToolCall(call: ClientToolCall): WebToolPresentation {
  const args = parseToolArguments(call) ?? {};
  const url = typeof args.url === 'string' ? args.url : '';
  const query = typeof args.query === 'string' ? args.query : '';

  if (call.name === 'web_fetch') {
    const result = resultRecord(call);
    const title =
      call.status !== 'failed' &&
      typeof result?.title === 'string' &&
      result.title.trim()
        ? result.title
        : '阅读网页';
    return {title, detail: hostOf(url) || undefined, sources: []};
  }

  return {
    title: '联网搜索',
    detail: query || undefined,
    sources: searchSources(resultRecord(call)),
  };
}

/** 折叠后的过程摘要，例如“联网搜索 · 阅读 2 个网页”。 */
export function presentWebToolProcess(calls: ClientToolCall[]): string {
  const labels: string[] = [];
  if (calls.some(call => call.name === 'web_search')) {
    labels.push('联网搜索');
  }

  const pages = new Set<string>();
  for (const call of calls) {
    if (call.name !== 'web_fetch' || call.status !== 'completed') continue;
    const url = parseToolArguments(call)?.url;
    if (typeof url === 'string' && url) pages.add(url);
  }
  if (pages.size > 0) {
    labels.push(`阅读 ${pages.size} 个网页`);
  }
  return labels.join(' · ') || `网页工具 · ${calls.length} 个步骤`;
}
