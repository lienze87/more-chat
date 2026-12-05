import {fetch as expoFetch} from 'expo/fetch';
import {WEB_TOOL_LIMITS} from '../../src/config/appConfig';
import type {ClientToolCall} from '../../src/domain/chat/types';
import {
  createWebToolsClient,
  fetchWebPage,
  searchWeb,
  webToolsUrl,
} from '../../src/adapters/api/webTools';
import {createClientTools} from '../../src/features/extensions/clientTools';

jest.mock('expo/fetch', () => ({fetch: jest.fn()}));

const mockFetch = jest.mocked(expoFetch);
const signal = new AbortController().signal;

const call = (name: string, args: Record<string, unknown>): ClientToolCall => ({
  id: 'tool',
  name,
  argumentsText: JSON.stringify(args),
  status: 'running',
});

function respond(body: unknown, status = 200) {
  mockFetch.mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as Awaited<ReturnType<typeof expoFetch>>);
}

const searchResponse = {
  results: [
    {
      title: '示例',
      url: 'https://example.com/a',
      snippet: '短摘要',
      summary: '长摘要',
      content: '',
      site_name: '示例站',
      site_icon: null,
      date: '2026-01-01T00:00:00+00:00',
    },
  ],
};

beforeEach(() => {
  mockFetch.mockReset();
});

describe('webToolsUrl', () => {
  it('normalizes chat base URLs to the v1 tool endpoints', () => {
    expect(webToolsUrl('https://api.deepseek.com', '/tools/search')).toBe(
      'https://api.deepseek.com/v1/tools/search',
    );
    expect(webToolsUrl('https://api.deepseek.com/v1', '/tools/fetch')).toBe(
      'https://api.deepseek.com/v1/tools/fetch',
    );
    expect(
      webToolsUrl(
        'https://api.deepseek.com/v1/chat/completions',
        '/tools/fetch',
      ),
    ).toBe('https://api.deepseek.com/v1/tools/fetch');
    expect(webToolsUrl('  ', '/tools/search')).toBe(
      'https://api.deepseek.com/v1/tools/search',
    );
  });
});

describe('Search / Fetch API', () => {
  it('posts a search request and parses the structured results', async () => {
    respond(searchResponse);
    const result = await searchWeb('DeepSeek', {
      apiKey: 'sk-test',
      baseUrl: 'https://api.deepseek.com',
      count: 3,
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.deepseek.com/v1/tools/search',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer sk-test',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({query: 'DeepSeek', count: 3}),
        signal: expect.any(AbortSignal),
      }),
    );
    expect(result.results[0]).toMatchObject({
      title: '示例',
      url: 'https://example.com/a',
      summary: '长摘要',
      site_name: '示例站',
    });
  });

  it('fetches a page and returns its Markdown content', async () => {
    respond({title: '示例页面', content: '# 正文'});
    const page = await fetchWebPage('https://example.com/a', {
      apiKey: 'sk-test',
      baseUrl: 'https://api.deepseek.com',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.deepseek.com/v1/tools/fetch',
      expect.objectContaining({
        body: JSON.stringify({url: 'https://example.com/a'}),
      }),
    );
    expect(page).toEqual({title: '示例页面', content: '# 正文'});
  });

  it.each([
    ['fetch', 403, '网页读取被目标站点的安全策略拒绝。'],
    ['fetch', 404, '未能获取可用的网页内容，链接可能不可用或被站点拦截。'],
    ['search', 429, '请求过于频繁，请稍后再试。'],
    ['search', 402, '账户余额不足，请前往 DeepSeek 开放平台充值。'],
  ] as const)(
    'maps %s HTTP %i to a localized tool error',
    async (kind, status, message) => {
      respond({error: {message: 'upstream detail'}}, status);
      const request =
        kind === 'fetch'
          ? fetchWebPage('https://example.com/a', {
              apiKey: 'sk-test',
              baseUrl: 'https://api.deepseek.com',
            })
          : searchWeb('DeepSeek', {
              apiKey: 'sk-test',
              baseUrl: 'https://api.deepseek.com',
            });
      await expect(request).rejects.toMatchObject({status, message});
    },
  );

  it('binds the API key and base URL in the client factory', async () => {
    respond(searchResponse);
    const client = createWebToolsClient({
      apiKey: 'sk-factory',
      baseUrl: 'https://api.deepseek.com',
    });
    await client.search('DeepSeek');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.deepseek.com/v1/tools/search',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer sk-factory',
        }),
      }),
    );
  });

  it('reports connection failures and timeouts', async () => {
    mockFetch.mockRejectedValueOnce(new Error('offline'));
    await expect(
      fetchWebPage('https://example.com/a', {
        apiKey: 'sk-test',
        baseUrl: 'https://api.deepseek.com',
      }),
    ).rejects.toThrow('网络连接失败');

    jest.useFakeTimers();
    try {
      mockFetch.mockImplementationOnce(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new Error('aborted')),
            );
          }),
      );
      const request = searchWeb('DeepSeek', {
        apiKey: 'sk-test',
        baseUrl: 'https://api.deepseek.com',
      }).catch((error: unknown) => error);
      jest.advanceTimersByTime(WEB_TOOL_LIMITS.timeoutMs);
      await expect(request).resolves.toMatchObject({
        message: '请求超时，请稍后重试。',
      });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('web client tools', () => {
  const web = {
    search: jest.fn(async () => searchResponse),
    fetch: jest.fn(async () => ({title: '示例页面', content: '# 正文'})),
  };

  it('registers only the web tools enabled in settings', () => {
    const tools = createClientTools([], false, {
      enabledWebTools: new Set(['web_search']),
      web,
    });
    const names = tools.definitions.map(tool => tool.function.name);
    expect(names).toContain('web_search');
    expect(names).not.toContain('web_fetch');
    expect(tools.has('web_search')).toBe(true);
    expect(tools.has('web_fetch')).toBe(false);
  });

  it('returns compact search results for the model', async () => {
    const tools = createClientTools([], false, {
      enabledWebTools: new Set(['web_search']),
      web,
    });
    const result = await tools.execute(
      call('web_search', {query: 'DeepSeek', count: 3}),
      signal,
    );
    expect(JSON.parse(result.text)).toEqual({
      query: 'DeepSeek',
      results: [
        {
          title: '示例',
          url: 'https://example.com/a',
          site_name: '示例站',
          date: '2026-01-01T00:00:00+00:00',
          summary: '长摘要',
        },
      ],
    });
  });

  it('fetches pages with a validated URL and truncates long content', async () => {
    const tools = createClientTools([], false, {
      enabledWebTools: new Set(['web_fetch']),
      web: {
        ...web,
        fetch: jest.fn(async () => ({
          title: '长页面',
          content: 'x'.repeat(WEB_TOOL_LIMITS.maxContentChars + 10),
        })),
      },
    });
    const result = await tools.execute(
      call('web_fetch', {url: 'https://example.com/a'}),
      signal,
    );
    const output = JSON.parse(result.text) as {
      title: string;
      content: string;
      truncated: boolean;
    };
    expect(output.title).toBe('长页面');
    expect(output.content).toHaveLength(WEB_TOOL_LIMITS.maxContentChars);
    expect(output.truncated).toBe(true);
    await expect(
      tools.execute(call('web_fetch', {url: 'file:///etc/passwd'}), signal),
    ).rejects.toThrow('http:// 或 https://');
  });

  it('keeps web tools out of code_exec', async () => {
    const tools = createClientTools([], false, {
      enabledWebTools: new Set(['web_search']),
      web,
    });
    web.search.mockClear();
    await expect(
      tools.execute(
        call('code_exec', {
          code: 'return await tools.call("web_search", {query: "DeepSeek"});',
        }),
        signal,
      ),
    ).rejects.toThrow('脚本可调用的工具');
    expect(web.search).not.toHaveBeenCalled();
  });
});
