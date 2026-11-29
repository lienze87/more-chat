import {fetch} from 'expo/fetch';
import {ApiError} from './errors';
import {SseEvent, SseParser} from './sseParser';

export type SseTermination =
  | 'eof'
  | 'cancelled'
  | 'timeout'
  | 'network_error'
  | 'http_error'
  | 'missing_body';

export interface SseTransportOptions {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onEvent: (event: SseEvent) => void;
  onDone: () => void;
  onResponse?: (httpStatus: number, requestId?: string) => void;
  onTermination?: (reason: SseTermination) => void;
  onError: (error: ApiError) => void;
}

export interface SseTransportHandle {
  abort: () => void;
}

const parseErrorMessage = (raw: string): string => {
  if (!raw) {
    return '';
  }
  try {
    const parsed = JSON.parse(raw) as {
      error?: {message?: string} | string;
      message?: string;
    };
    if (typeof parsed.error === 'string') {
      return parsed.error;
    }
    return parsed.error?.message ?? parsed.message ?? raw;
  } catch {
    return raw;
  }
};

/** 通过 Expo Fetch 读取 SSE 字节流，跨分片解码 UTF-8。 */
export function openSseTransport(
  options: SseTransportOptions,
): SseTransportHandle {
  const controller = new AbortController();
  let completed = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;

  const finish = (reason: SseTermination, error?: ApiError) => {
    if (completed) {
      return;
    }
    completed = true;
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
    options.onTermination?.(reason);
    if (error) {
      options.onError(error);
    } else {
      options.onDone();
    }
  };

  const abort = () => {
    if (!completed) {
      controller.abort();
      finish('cancelled');
    }
  };

  async function receive() {
    try {
      const response = await fetch(options.url, {
        method: 'POST',
        headers: {...options.headers, Accept: 'text/event-stream'},
        body: options.body,
        signal: controller.signal,
      });

      if (completed) {
        return;
      }
      // 只透出状态与请求 ID；错误正文仍交给上层决定是否展示。
      const requestId =
        response.headers?.get('x-request-id') ??
        response.headers?.get('request-id') ??
        undefined;
      options.onResponse?.(response.status, requestId);
      if (!response.ok) {
        const message = parseErrorMessage(await response.text());
        finish(
          'http_error',
          new ApiError(message || `请求失败（HTTP ${response.status}）`, {
            status: response.status,
          }),
        );
        return;
      }
      if (!response.body) {
        finish('missing_body', new ApiError('服务未返回响应流。'));
        return;
      }

      const parser = new SseParser();
      const decoder = new TextDecoder();
      const reader = response.body.getReader();
      const emit = (events: SseEvent[]) => {
        for (const event of events) {
          if (completed) {
            break;
          }
          options.onEvent(event);
        }
      };
      try {
        for (;;) {
          if (completed) {
            break;
          }
          const {done, value} = await reader.read();
          if (done) {
            emit(parser.push(decoder.decode()));
            emit(parser.flush());
            finish('eof');
            break;
          }
          emit(parser.push(decoder.decode(value, {stream: true})));
        }
      } finally {
        reader.releaseLock();
      }
    } catch {
      finish('network_error', new ApiError('网络连接失败，请检查网络后重试。'));
    }
  }

  if (options.signal?.aborted) {
    abort();
    return {abort};
  }
  options.signal?.addEventListener('abort', abort, {once: true});
  if (options.timeoutMs && options.timeoutMs > 0) {
    timeout = setTimeout(() => {
      controller.abort();
      finish('timeout', new ApiError('请求超时，请稍后重试。'));
    }, options.timeoutMs);
  }
  void receive();
  return {abort};
}
