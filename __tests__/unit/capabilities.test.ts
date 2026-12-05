import {
  enabledWebToolCapabilities,
  WEB_TOOL_CAPABILITIES,
} from '../../src/domain/chat/capabilities';
import {DEFAULT_SETTINGS} from '../../src/domain/settings/types';

describe('web tool capabilities', () => {
  it('enables both web tools with default settings', () => {
    expect(enabledWebToolCapabilities(DEFAULT_SETTINGS)).toEqual([
      {tool: 'web_search', setting: 'webSearch', label: '联网搜索'},
      {tool: 'web_fetch', setting: 'readUrl', label: '阅读链接'},
    ]);
  });

  it('follows each setting independently and keeps catalog order', () => {
    expect(
      enabledWebToolCapabilities({
        ...DEFAULT_SETTINGS,
        webSearch: false,
      }),
    ).toEqual([{tool: 'web_fetch', setting: 'readUrl', label: '阅读链接'}]);
    expect(
      enabledWebToolCapabilities({
        ...DEFAULT_SETTINGS,
        readUrl: false,
      }),
    ).toEqual([{tool: 'web_search', setting: 'webSearch', label: '联网搜索'}]);
    expect(
      enabledWebToolCapabilities({
        ...DEFAULT_SETTINGS,
        webSearch: false,
        readUrl: false,
      }),
    ).toEqual([]);
  });

  it('keeps the catalog in declaration order', () => {
    expect(WEB_TOOL_CAPABILITIES.map(capability => capability.tool)).toEqual([
      'web_search',
      'web_fetch',
    ]);
  });
});
