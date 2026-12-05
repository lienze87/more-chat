import {fetch} from 'expo/fetch';
import {
  chatCompletionsUrl,
  streamChatCompletion,
} from '../../src/adapters/api/chatClient';
import {CHAT_LIMITS} from '../../src/config/appConfig';
import {DEFAULT_BASE_URL} from '../../src/domain/settings/types';

describe('chatCompletionsUrl', () => {
  it('falls back to the shared default base url', () => {
    expect(chatCompletionsUrl('')).toBe(`${DEFAULT_BASE_URL}/chat/completions`);
    expect(chatCompletionsUrl('   ')).toBe(
      `${DEFAULT_BASE_URL}/chat/completions`,
    );
  });

  it('trims whitespace and trailing slashes', () => {
    expect(chatCompletionsUrl(' https://example.com/v1/ ')).toBe(
      'https://example.com/v1/chat/completions',
    );
  });

  it('keeps an explicit completions endpoint', () => {
    expect(chatCompletionsUrl('https://example.com/chat/completions')).toBe(
      'https://example.com/chat/completions',
    );
  });
});

jest.mock('expo/fetch', () => ({fetch: jest.fn()}));

it.each([
  ['[DONE]', 'done'],
  ['', 'eof'],
])(
  'reports the stream terminal for %j and counts unreadable events',
  async (marker, outcome) => {
    jest.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: new ReadableStream({
        start(controller) {
          const tail = marker ? `data: ${marker}\n\n` : '';
          controller.enqueue(
            new TextEncoder().encode('data: corrupt\n\ndata: null\n\n' + tail),
          );
          controller.close();
        },
      }),
    } as Awaited<ReturnType<typeof fetch>>);
    const onDiagnostics = jest.fn();
    const onChunk = jest.fn();
    await new Promise<void>((resolve, reject) => {
      streamChatCompletion({
        apiKey: 'key',
        baseUrl: '',
        request: {model: 'deepseek-flash', messages: [], stream: true},
        onChunk,
        onDiagnostics,
        onDone: resolve,
        onError: reject,
      });
    });
    expect(onDiagnostics).toHaveBeenCalledTimes(1);
    expect(onDiagnostics).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome,
        httpStatus: 200,
        invalidEvents: 2,
      }),
    );
    expect(onChunk).not.toHaveBeenCalled();
  },
);

it('passes the response request id and provider error code to diagnostics', async () => {
  jest.mocked(fetch).mockResolvedValueOnce({
    ok: true,
    status: 200,
    headers: new Headers({'x-request-id': 'req-1'}),
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            'data: {"error":{"message":"secret detail","code":"invalid_api_key"}}\n\n',
          ),
        );
        controller.close();
      },
    }),
  } as Awaited<ReturnType<typeof fetch>>);
  const onDiagnostics = jest.fn();
  const onError = jest.fn();
  await new Promise<void>(resolve => {
    streamChatCompletion({
      apiKey: 'key',
      baseUrl: '',
      request: {model: 'deepseek-flash', messages: [], stream: true},
      onChunk: jest.fn(),
      onDiagnostics,
      onDone: resolve,
      onError: error => {
        onError(error);
        resolve();
      },
    });
  });
  expect(onDiagnostics).toHaveBeenCalledWith(
    expect.objectContaining({
      outcome: 'provider_error',
      httpStatus: 200,
      requestId: 'req-1',
      errorCode: 'invalid_api_key',
      invalidEvents: 0,
    }),
  );
  expect(onError).toHaveBeenCalledTimes(1);
});

it('reports an HTTP failure termination with the status code', async () => {
  jest.mocked(fetch).mockResolvedValueOnce({
    ok: false,
    status: 429,
    headers: new Headers({'request-id': 'req-2'}),
    text: async () => '{"error":{"message":"rate limited"}}',
  } as Awaited<ReturnType<typeof fetch>>);
  const onDiagnostics = jest.fn();
  await new Promise<void>(resolve => {
    streamChatCompletion({
      apiKey: 'key',
      baseUrl: '',
      request: {model: 'deepseek-flash', messages: [], stream: true},
      onChunk: jest.fn(),
      onDiagnostics,
      onDone: resolve,
      onError: () => resolve(),
    });
  });
  expect(onDiagnostics).toHaveBeenCalledWith(
    expect.objectContaining({
      outcome: 'http_error',
      httpStatus: 429,
      requestId: 'req-2',
      invalidEvents: 0,
    }),
  );
});

it.each([
  [40001, '40001'],
  [{detail: 'not-an-id'}, undefined],
  [
    'x'.repeat(CHAT_LIMITS.maxDiagnosticIdLength + 10),
    'x'.repeat(CHAT_LIMITS.maxDiagnosticIdLength),
  ],
] as const)(
  'normalizes provider error code %j before diagnostics',
  async (code, expected) => {
    jest.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              `data: ${JSON.stringify({error: {message: 'blocked', code}})}\n\n`,
            ),
          );
          controller.close();
        },
      }),
    } as Awaited<ReturnType<typeof fetch>>);
    const onDiagnostics = jest.fn();
    await new Promise<void>(resolve => {
      streamChatCompletion({
        apiKey: 'key',
        baseUrl: '',
        request: {model: 'deepseek-flash', messages: [], stream: true},
        onChunk: jest.fn(),
        onDiagnostics,
        onDone: resolve,
        onError: () => resolve(),
      });
    });
    expect(onDiagnostics).toHaveBeenCalledWith(
      expect.objectContaining({outcome: 'provider_error', errorCode: expected}),
    );
  },
);
