import type {ClientToolCall} from '../../src/domain/chat/types';
import {
  isWebTool,
  presentWebToolCall,
  presentWebToolProcess,
} from '../../src/ui/components/webToolPresentation';

const call = (overrides: Partial<ClientToolCall> = {}): ClientToolCall => ({
  id: 'call_1',
  name: 'web_search',
  argumentsText: '{"query":"天气"}',
  status: 'completed',
  ...overrides,
});

describe('presentWebToolCall', () => {
  it('presents the search query and result sources', () => {
    expect(
      presentWebToolCall(
        call({
          result: JSON.stringify({
            query: '天气',
            results: [
              {
                title: '示例天气',
                url: 'https://www.example.com/weather',
                site_name: '示例站',
              },
              {title: '', url: 'https://fallback.example.com/a'},
            ],
          }),
        }),
      ),
    ).toEqual({
      title: '联网搜索',
      detail: '天气',
      sources: [
        {
          title: '示例天气',
          url: 'https://www.example.com/weather',
          siteName: '示例站',
        },
        {
          title: 'https://fallback.example.com/a',
          url: 'https://fallback.example.com/a',
        },
      ],
    });
  });

  it('prefers the fetched page title and falls back to the host', () => {
    expect(
      presentWebToolCall(
        call({
          name: 'web_fetch',
          argumentsText: '{"url":"https://www.example.com/a"}',
          result: JSON.stringify({title: '示例页面', content: '# 正文'}),
        }),
      ),
    ).toEqual({title: '示例页面', detail: 'example.com', sources: []});
    expect(
      presentWebToolCall(
        call({
          name: 'web_fetch',
          argumentsText: '{"url":"https://www.example.com/a"}',
          result: JSON.stringify({title: '', content: ''}),
        }),
      ),
    ).toEqual({title: '阅读网页', detail: 'example.com', sources: []});
  });

  it('keeps the host when a page read fails', () => {
    expect(
      presentWebToolCall(
        call({
          name: 'web_fetch',
          argumentsText: '{"url":"https://docs.example.com/x"}',
          status: 'failed',
          error: '网页读取被目标站点的安全策略拒绝。',
        }),
      ),
    ).toEqual({title: '阅读网页', detail: 'docs.example.com', sources: []});
  });

  it('tolerates incomplete or malformed tool data', () => {
    expect(
      presentWebToolCall(call({argumentsText: 'not json', result: 'not json'})),
    ).toEqual({
      title: '联网搜索',
      detail: undefined,
      sources: [],
    });
  });
});

describe('presentWebToolProcess', () => {
  it('summarizes searches and distinct completed pages', () => {
    const calls = [
      call(),
      call({
        id: 'fetch_1',
        name: 'web_fetch',
        argumentsText: '{"url":"https://a.example.com"}',
        status: 'completed',
      }),
      call({
        id: 'fetch_2',
        name: 'web_fetch',
        argumentsText: '{"url":"https://b.example.com"}',
        status: 'completed',
      }),
      // 同一 URL 只计一次。
      call({
        id: 'fetch_3',
        name: 'web_fetch',
        argumentsText: '{"url":"https://a.example.com"}',
        status: 'completed',
      }),
      // 未完成的页面不计入阅读数。
      call({
        id: 'fetch_failed',
        name: 'web_fetch',
        argumentsText: '{"url":"https://failed.example.com"}',
        status: 'failed',
      }),
    ];

    expect(presentWebToolProcess(calls)).toBe('联网搜索 · 阅读 2 个网页');
  });

  it('falls back to a step count when there is nothing to summarize', () => {
    expect(presentWebToolProcess([])).toBe('网页工具 · 0 个步骤');
    expect(
      presentWebToolProcess([
        call({name: 'web_fetch', argumentsText: '{}', status: 'failed'}),
        call({
          id: 'fetch_1',
          name: 'web_fetch',
          argumentsText: '{}',
          status: 'running',
        }),
      ]),
    ).toBe('网页工具 · 2 个步骤');
  });
});

describe('isWebTool', () => {
  it('recognizes only the two web tools', () => {
    expect(isWebTool('web_search')).toBe(true);
    expect(isWebTool('web_fetch')).toBe(true);
    expect(isWebTool('read_file')).toBe(false);
  });
});
