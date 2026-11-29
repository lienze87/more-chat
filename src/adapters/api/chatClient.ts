import type {ChatCompletionChunk, ChatCompletionRequest} from './types';
import {DEFAULT_BASE_URL} from '../../domain/settings/types';
import {CHAT_LIMITS} from '../../config/appConfig';
import {ApiError} from './errors';
import {
  openSseTransport,
  type SseTermination,
  type SseTransportHandle,
} from './sseTransport';

export interface StreamDiagnostics {
  outcome: SseTermination | 'done' | 'provider_error';
  httpStatus?: number;
  requestId?: string;
  /** 服务端返回的错误码，例如 invalid_api_key。只保留短标识，不含错误原文。 */
  errorCode?: string;
  invalidEvents: number;
}

export interface StreamChatOptions {
  apiKey: string;
  baseUrl: string;
  request: ChatCompletionRequest;
  signal?: AbortSignal;
  timeoutMs?: number;
  onChunk: (chunk: ChatCompletionChunk) => void;
  onDone: () => void;
  onDiagnostics?: (diagnostics: StreamDiagnostics) => void;
  onError: (error: ApiError) => void;
}

export interface StreamChatHandle {
  abort: () => void;
}

/**
 * provider 返回的 code / request id 属于不可信数据；统一转成短字符串，
 * 避免非字符串值让事件校验失败，也避免长文本进入诊断导出。
 */
function diagnosticId(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return undefined;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return undefined;
  }
  const text = String(value).trim();
  return text ? text.slice(0, CHAT_LIMITS.maxDiagnosticIdLength) : undefined;
}

export function chatCompletionsUrl(baseUrl: string): string {
  const trimmed = (baseUrl || '').trim().replace(/\/+$/, '');
  const base = trimmed || DEFAULT_BASE_URL;
  if (base.endsWith('/chat/completions')) {
    return base;
  }
  return `${base}/chat/completions`;
}

export function streamChatCompletion(
  options: StreamChatOptions,
): StreamChatHandle {
  const {apiKey, baseUrl, request, signal, timeoutMs} = options;
  let settled = false;
  let doneMarker = false;
  let invalidEvents = 0;
  let transportEnd: SseTermination = 'network_error';
  let httpStatus: number | undefined;
  let requestId: string | undefined;
  let errorCode: string | undefined;
  const report = (outcome: StreamDiagnostics['outcome']) =>
    options.onDiagnostics?.({
      outcome,
      httpStatus,
      requestId,
      errorCode,
      invalidEvents,
    });
  let transport: SseTransportHandle | null = null;

  const finishWithError = (
    error: ApiError,
    outcome: StreamDiagnostics['outcome'] = transportEnd,
  ) => {
    if (settled) {
      return;
    }
    settled = true;
    report(outcome);
    options.onError(error);
  };

  const finishNormally = () => {
    if (settled) {
      return;
    }
    settled = true;
    report(doneMarker ? 'done' : transportEnd);
    options.onDone();
  };

  transport = openSseTransport({
    url: chatCompletionsUrl(baseUrl),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache',
    },
    body: JSON.stringify(request),
    signal,
    timeoutMs,
    onEvent: event => {
      const data = event.data?.trim();
      if (data === '[DONE]') {
        doneMarker = true;
        transport?.abort();
        return;
      }
      if (!data) {
        return;
      }
      let parsed: ChatCompletionChunk & {
        error?: {message?: string; code?: string};
      };
      try {
        parsed = JSON.parse(data);
      } catch {
        invalidEvents += 1;
        return;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        invalidEvents += 1;
        return;
      }
      if (parsed.error) {
        errorCode = diagnosticId(parsed.error.code);
        finishWithError(
          new ApiError(parsed.error.message ?? '服务返回错误', {
            code: errorCode,
          }),
          'provider_error',
        );
        transport?.abort();
        return;
      }
      options.onChunk(parsed);
    },
    onResponse: (status, id) => {
      httpStatus = status;
      requestId = diagnosticId(id);
    },
    onTermination: outcome => {
      transportEnd = outcome;
    },
    onDone: finishNormally,
    onError: finishWithError,
  });

  return {
    abort: () => transport?.abort(),
  };
}
