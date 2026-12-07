import {fetch as expoFetch} from 'expo/fetch';
import {z} from 'zod';
import {MODEL_CATALOG_LIMITS} from '../../config/appConfig';
import {DEFAULT_BASE_URL} from '../../domain/settings/types';
import {ApiError, MissingApiKeyError} from './errors';

/**
 * DeepSeek 模型列表接口（OpenAI 兼容的 `GET /models`）；设置页的模型选项完全由它决定。
 * 参考：https://api-docs.deepseek.com/api/list-models
 */

const modelsResponseSchema = z.looseObject({
  data: z.array(z.looseObject({id: z.string()})),
});

export interface ModelInfo {
  id: string;
}

export interface FetchModelsOptions {
  apiKey: string;
  baseUrl: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/**
 * Base URL 可能已经带 `/v1` 或完整的 `/chat/completions`，这里统一归一化，
 * 避免拼出 `/chat/completions/models` 这类无效地址。
 */
export function modelsUrl(baseUrl: string): string {
  const trimmed = (baseUrl || '').trim().replace(/\/+$/, '');
  const base = (trimmed || DEFAULT_BASE_URL).replace(
    /\/chat\/completions$/i,
    '',
  );
  return /\/models$/i.test(base) ? base : `${base}/models`;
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
  return raw.trim().slice(0, 200);
}

export async function fetchModels(
  options: FetchModelsOptions,
): Promise<ModelInfo[]> {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new MissingApiKeyError();
  if (options.signal?.aborted) throw new ApiError('模型列表请求已取消。');

  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? MODEL_CATALOG_LIMITS.timeoutMs);
  options.signal?.addEventListener('abort', abort, {once: true});

  try {
    const response = await expoFetch(modelsUrl(options.baseUrl), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (timedOut) throw new ApiError('获取模型列表超时，请稍后重试。');
    const text = await response.text();
    if (!response.ok) {
      throw new ApiError(
        parseErrorMessage(text) ||
          `模型列表请求失败（HTTP ${response.status}）。`,
        {status: response.status},
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(text) as unknown;
    } catch {
      throw new ApiError('模型列表返回了无法解析的数据。');
    }
    const checked = modelsResponseSchema.safeParse(parsedJson);
    if (!checked.success) {
      throw new ApiError('模型列表返回的数据格式与预期不符。');
    }

    const seen = new Set<string>();
    const models: ModelInfo[] = [];
    for (const entry of checked.data.data) {
      const id = entry.id.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      models.push({id});
      if (models.length >= MODEL_CATALOG_LIMITS.maxModels) break;
    }
    return models;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (options.signal?.aborted) throw new ApiError('模型列表请求已取消。');
    if (timedOut) throw new ApiError('获取模型列表超时，请稍后重试。');
    throw new ApiError('网络连接失败，请检查网络后重试。');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
}
