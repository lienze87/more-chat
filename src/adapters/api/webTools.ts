import {fetch as expoFetch} from 'expo/fetch';
import {z} from 'zod';
import {WEB_TOOL_LIMITS} from '../../config/appConfig';
import {DEFAULT_BASE_URL} from '../../domain/settings/types';
import {ApiError} from './errors';

/**
 * DeepSeek 独立网页工具 API（Search / Fetch）。
 *
 * 与 Chat Completions 的服务端工具不同，这两个接口由客户端直接调用并按成功
 * 请求计费：Search 返回结构化结果，Fetch 返回网页 Markdown 正文。
 * 参考：https://api-docs.deepseek.com/zh-cn/guides/search/
 */

const SEARCH_ENDPOINT = '/tools/search';
const FETCH_ENDPOINT = '/tools/fetch';

const searchItemSchema = z.looseObject({
  title: z
    .string()
    .nullish()
    .transform(value => value ?? ''),
  url: z.string(),
  snippet: z
    .string()
    .nullish()
    .transform(value => value ?? ''),
  summary: z
    .string()
    .nullish()
    .transform(value => value ?? ''),
  content: z
    .string()
    .nullish()
    .transform(value => value ?? ''),
  site_name: z.string().nullish(),
  site_icon: z.string().nullish(),
  date: z.string().nullish(),
  rerank_score: z.number().optional(),
  authority: z.number().optional(),
});

const searchResponseSchema = z.looseObject({
  results: z.array(searchItemSchema),
});

const fetchResponseSchema = z.looseObject({
  title: z
    .string()
    .nullish()
    .transform(value => value ?? ''),
  content: z
    .string()
    .nullish()
    .transform(value => value ?? ''),
});

export type WebSearchResponse = z.infer<typeof searchResponseSchema>;
export type WebFetchResponse = z.infer<typeof fetchResponseSchema>;

export interface WebRequestOptions {
  apiKey: string;
  baseUrl: string;
  signal?: AbortSignal;
}

export interface WebSearchOptions extends WebRequestOptions {
  count?: number;
}

export interface WebToolsClient {
  search(
    query: string,
    options?: {count?: number; signal?: AbortSignal},
  ): Promise<WebSearchResponse>;
  fetch(
    url: string,
    options?: {signal?: AbortSignal},
  ): Promise<WebFetchResponse>;
}

/**
 * 工具接口固定挂在 `/v1` 下，而聊天 Base URL 可能已经带 `/v1` 或完整
 * `/chat/completions`；这里统一归一化，避免拼出重复版本段。
 */
export function webToolsUrl(
  baseUrl: string,
  endpoint: typeof SEARCH_ENDPOINT | typeof FETCH_ENDPOINT,
): string {
  const trimmed = (baseUrl || '').trim().replace(/\/+$/, '');
  const base = (trimmed || DEFAULT_BASE_URL).replace(
    /\/chat\/completions$/i,
    '',
  );
  return /\/v1$/i.test(base) ? `${base}${endpoint}` : `${base}/v1${endpoint}`;
}

function parseErrorMessage(raw: string): string {
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw) as {
      error?: {message?: unknown} | string;
      message?: unknown;
    };
    if (typeof parsed.error === 'string') return parsed.error;
    if (typeof parsed.error?.message === 'string') return parsed.error.message;
    if (typeof parsed.message === 'string') return parsed.message;
  } catch {
    // 非 JSON 错误体按原文展示。
  }
  return raw.trim().slice(0, 500);
}

function toolErrorMessage(
  status: number,
  apiMessage: string,
  kind: 'search' | 'fetch',
): string {
  switch (status) {
    case 400:
      return apiMessage || '工具请求参数有误（400）。';
    case 401:
      return 'API Key 无效或已过期，请在设置中检查。';
    case 402:
      return '账户余额不足，请前往 DeepSeek 开放平台充值。';
    case 403:
      return kind === 'fetch'
        ? '网页读取被目标站点的安全策略拒绝。'
        : '联网搜索请求被拒绝，请检查 API Key 权限。';
    case 404:
      return kind === 'fetch'
        ? '未能获取可用的网页内容，链接可能不可用或被站点拦截。'
        : '工具接口地址不存在，请检查 Base URL。';
    case 408:
      return '请求超时，请稍后重试。';
    case 413:
      return '请求内容超过大小限制。';
    case 429:
      return '请求过于频繁，请稍后再试。';
    default:
      return status >= 500
        ? 'DeepSeek 服务暂时不可用，请稍后重试。'
        : apiMessage || `工具请求失败（HTTP ${status}）。`;
  }
}

async function postJson(
  endpoint: typeof SEARCH_ENDPOINT | typeof FETCH_ENDPOINT,
  body: Record<string, unknown>,
  options: WebRequestOptions,
  kind: 'search' | 'fetch',
): Promise<unknown> {
  if (options.signal?.aborted) {
    throw new ApiError('工具调用已停止。');
  }
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, WEB_TOOL_LIMITS.timeoutMs);
  options.signal?.addEventListener('abort', abort, {once: true});

  try {
    const response = await expoFetch(webToolsUrl(options.baseUrl, endpoint), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (timedOut) throw new ApiError('请求超时，请稍后重试。');
    const text = await response.text();
    if (!response.ok) {
      throw new ApiError(
        toolErrorMessage(response.status, parseErrorMessage(text), kind),
        {status: response.status},
      );
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ApiError('工具服务返回了无法解析的数据。');
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (options.signal?.aborted) throw new ApiError('工具调用已停止。');
    if (timedOut) throw new ApiError('请求超时，请稍后重试。');
    throw new ApiError('网络连接失败，请检查网络后重试。');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
}

export async function searchWeb(
  query: string,
  options: WebSearchOptions,
): Promise<WebSearchResponse> {
  const parsed = await postJson(
    SEARCH_ENDPOINT,
    {
      query,
      ...(options.count === undefined ? {} : {count: options.count}),
    },
    options,
    'search',
  );
  const checked = searchResponseSchema.safeParse(parsed);
  if (!checked.success) {
    throw new ApiError('搜索服务返回的数据格式与预期不符。');
  }
  return checked.data;
}

export async function fetchWebPage(
  url: string,
  options: WebRequestOptions,
): Promise<WebFetchResponse> {
  const parsed = await postJson(FETCH_ENDPOINT, {url}, options, 'fetch');
  const checked = fetchResponseSchema.safeParse(parsed);
  if (!checked.success) {
    throw new ApiError('网页读取服务返回的数据格式与预期不符。');
  }
  return checked.data;
}

/** 按运行配置创建绑定 API Key 与 Base URL 的工具客户端。 */
export function createWebToolsClient(
  config: Pick<WebRequestOptions, 'apiKey' | 'baseUrl'>,
): WebToolsClient {
  return {
    search: (query, options = {}) => searchWeb(query, {...config, ...options}),
    fetch: (url, options = {}) => fetchWebPage(url, {...config, ...options}),
  };
}
