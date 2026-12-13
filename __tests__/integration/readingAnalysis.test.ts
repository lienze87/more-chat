import {
  streamChatCompletion,
  type StreamChatOptions,
} from '../../src/adapters/api/chatClient';

import type {DocumentSnapshot} from '../../src/domain/reading';
import {analysisTargets, sections} from '../../src/domain/readingContent';
import {
  loadContent,
  saveContent,
  useContent,
} from '../../src/features/reading/content';
import {
  previewAnalysis,
  runAnalysis,
  useAnalysis,
} from '../../src/features/reading/taskRuntime';
import {
  analysisClient,
  parseAnalysis,
} from '../../src/features/reading/contentGeneration';
import {readerTool} from '../../src/features/reading/readerTool';
import {READING} from '../../src/config/appConfig';

const mockStorage = new Map<string, string>();
jest.mock('../../src/adapters/data/readingStorage', () => ({
  readingStorage: {
    keys: async () => [...mockStorage.keys()],
    get: async (key: string) => mockStorage.get(key),
    set: async (key: string, value: string) => mockStorage.set(key, value),
    update: async (key: string, change: (prev: string | null) => string) =>
      mockStorage.set(key, change(mockStorage.get(key) ?? null)),
  },
}));
jest.mock('../../src/features/chat/writeAccess', () => ({
  hasWriteAccess: async () => true,
}));
jest.mock('../../src/features/settings/settingsStore', () => ({
  useSettingsStore: {
    getState: () => ({
      apiKey: 'fake',
      settings: jest.requireActual('../../src/domain/settings/types')
        .DEFAULT_SETTINGS,
    }),
  },
}));
jest.mock('../../src/adapters/api/chatClient', () => ({
  streamChatCompletion: jest.fn(),
}));
jest.mock('../../src/features/reading/library', () => ({
  loadDocument: async () => mockDocument,
}));
const mockDocument: DocumentSnapshot = {
  revision: 'r',
  source: 'workspace/a.md',
  title: 'Paper',
  bytes: 100,
  blocks: [
    {kind: 'heading', level: 1, text: 'Paper', section: 'Paper'},
    {kind: 'heading', level: 2, text: 'Intro', section: 'Intro'},
    {kind: 'paragraph', text: '😀 abc', section: 'Intro'},
    {kind: 'item', text: 'def', section: 'Intro'},
    {kind: 'heading', level: 3, text: 'Sub', section: 'Sub'},
    {kind: 'formula', text: 'x+y', section: 'Sub'},
    {kind: 'heading', level: 2, text: 'Intro', section: 'Intro'},
    {kind: 'code', text: 'skip', section: 'Intro'},
    {kind: 'paragraph', text: 'ghi', section: 'Intro'},
  ],
};
const doc = mockDocument;
const stream = jest.mocked(streamChatCompletion);
function respond(options: StreamChatOptions, ids?: string[]) {
  const {items} = JSON.parse(options.request.messages[1].content as string) as {
    items: {id: string}[];
  };
  const content = JSON.stringify({
    items: (ids ?? items.map(item => item.id)).map(id => ({
      id,
      text: '结果' + id,
    })),
  });
  options.onChunk({
    id: 'reply',
    choices: [{index: 0, delta: {content}, finish_reason: 'stop'}],
  });
  options.onDone();
  return {abort: jest.fn()};
}
beforeEach(() => {
  mockStorage.clear();
  useContent.setState({}, true);
  useAnalysis.setState({progress: undefined});
  stream.mockReset().mockImplementation(options => respond(options));
});
it('同名标题、多级范围和无标题 Markdown', () => {
  expect(sections(doc).map(({first, last}) => [first, last])).toEqual([
    [0, 8],
    [1, 5],
    [4, 5],
    [6, 8],
  ]);
  expect(analysisTargets(doc).map(range => range.first)).toEqual([1, 4, 6]);
  // 标题之前的正文不参与总结，包住全篇的一级标题只作目录名。
  expect(
    analysisTargets({
      ...doc,
      blocks: [
        {kind: 'paragraph', text: '前言', section: 'Paper'},
        ...doc.blocks,
      ],
    }).map(range => range.first),
  ).toEqual([2, 5, 7]);
  expect(sections({...doc, blocks: doc.blocks.slice(2, 4)})).toEqual([
    {first: 0, start: 0, last: 1, end: 3},
  ]);
  // 没有标题时按全篇处理。
  expect(analysisTargets({...doc, blocks: doc.blocks.slice(2, 4)})).toEqual([
    {first: 0, start: 0, last: 1, end: 3},
  ]);
});
it('校验返回 ID、重复项、缺失项和截断', () => {
  const inputs = [
    {id: 'b0', text: 'a'},
    {id: 'b1', text: 'b'},
  ];
  const result = (...ids: string[]) =>
    parseAnalysis(
      JSON.stringify({items: ids.map(id => ({id, text: '中文'}))}),
      inputs,
    );
  expect(result('b1')).toEqual([undefined, '中文']);
  expect(() => result('b0', 'b0')).toThrow('章节总结结果不完整');
  expect(() => result('b3')).toThrow('章节总结结果不完整');
  expect(() => parseAnalysis('{"items":', inputs)).toThrow(
    '章节总结结果不完整',
  );
});
it('生成结果可复用，缺失章节按版本重新生成', async () => {
  await runAnalysis(doc);
  expect(useAnalysis.getState().progress).toMatchObject({
    done: 3,
    status: 'completed',
  });
  expect(stream).toHaveBeenCalledTimes(3);
  useContent.setState({}, true);
  await runAnalysis(doc);
  expect(stream).toHaveBeenCalledTimes(3);
  expect((await previewAnalysis({...doc, revision: 'new'})).reused).toBe(0);
});
it('失败后保留缺失段落，重新生成只补缺失项', async () => {
  stream.mockImplementation(options => respond(options, []));
  await runAnalysis(doc);
  expect(useAnalysis.getState().progress).toMatchObject({
    done: 0,
    failed: 3,
    status: 'partial',
  });
  expect((await previewAnalysis(doc)).missing).toHaveLength(3);

  stream.mockImplementation(options => respond(options));
  await runAnalysis(doc);
  expect(useAnalysis.getState().progress).toMatchObject({
    done: 3,
    status: 'completed',
  });
  const saved = (await loadContent('r')).items;
  expect(Object.values(saved)).toHaveLength(3);
  expect(Object.values(saved).every(item => item.kind === 'summary')).toBe(
    true,
  );
});
it('读取时跳过旧版本无法解析的总结分片', async () => {
  mockStorage.set(
    'analysis:r:v1:0',
    JSON.stringify([
      {
        kind: 'explanation',
        range: {first: 1, start: 0, last: 1, end: 9},
        text: '旧解析',
        model: 'model',
        taskId: 'old',
        createdAt: 1,
      },
      {
        kind: 'summary',
        range: {first: 4, start: 0, last: 4, end: 9},
        text: '旧总结',
        model: 'model',
        taskId: 'old',
        createdAt: 1,
      },
    ]),
  );
  const state = await loadContent('r');
  expect(Object.values(state.items).map(item => item.text)).toEqual(['旧总结']);

  await saveContent('r', {
    range: {first: 6, start: 0, last: 6, end: 3},
    kind: 'summary',
    text: '新总结',
    model: 'model',
    taskId: 'new',
    createdAt: 2,
  });
  const stored = JSON.parse(mockStorage.get('analysis:r:v1:0')!);
  expect(stored.map((item: {text: string}) => item.text).sort()).toEqual(
    ['新总结', '旧总结'].sort(),
  );
});
it('长章节分层归纳，禁用工具，中文提示，截断时不提交', async () => {
  const client = analysisClient();
  const text = 'A'.repeat(READING.analysis.summaryChars + 1);
  await client.generate(
    {...doc, blocks: [{kind: 'paragraph', text, section: ''}]},
    {
      first: 0,
      last: 0,
      start: 0,
      end: text.length,
    },
  );
  expect(stream).toHaveBeenCalledTimes(3);
  expect(stream.mock.calls[0][0].request.tools).toBeUndefined();
  expect(stream.mock.calls[0][0].request.messages[0].content).toContain(
    '简体中文',
  );
  stream.mockImplementation(options => {
    options.onChunk({
      id: 'reply',
      choices: [{index: 0, delta: {content: '{}'}, finish_reason: 'length'}],
    });
    options.onDone();
    return {abort: jest.fn()};
  });
  await runAnalysis(doc);
  expect((await loadContent('r')).items).toEqual({});
});
it('工具只查询已保存的章节总结，不会自动发起模型请求', async () => {
  const tool = readerTool(
    new Map([['r', {revision_id: 'r', document_id: 'd', title: 'Paper'}]]),
    new Map(),
    {author: 'assistant', conversationId: 'c', groupId: 'g'},
  );
  const context = {callId: 'call', signal: new AbortController().signal};
  await expect(
    tool.execute({op: 'contents', revision_id: 'other'}, context),
  ).rejects.toThrow('已关联');
  expect(stream).not.toHaveBeenCalled();
  await runAnalysis(doc);
  const contents = await tool.execute({op: 'contents'}, context);
  expect(JSON.parse(contents.text).contents).toHaveLength(3);
});
