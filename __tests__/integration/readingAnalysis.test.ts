import {
  streamChatCompletion,
  type StreamChatOptions,
} from '../../src/adapters/api/chatClient';

import type {DocumentSnapshot} from '../../src/domain/reading';
import {
  analysisTargets,
  analysisBatches,
  sections,
} from '../../src/domain/readingContent';
import {
  loadContent,
  useContent,
  setContentMode,
} from '../../src/features/reading/content';
import {
  pauseAnalysis,
  previewAnalysis,
  runAnalysis,
  useAnalysis,
  removeAnalysis,
  cancelAnalysis,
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
const plan = {kind: 'explanation', scope: 'document', index: 0} as const;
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
it('同名标题、多级范围、批次边界及无标题 Markdown', () => {
  expect(sections(doc).map(({first, last}) => [first, last])).toEqual([
    [0, 8],
    [1, 5],
    [4, 5],
    [6, 8],
  ]);
  expect(
    analysisTargets(doc, {...plan, kind: 'summary'}).map(range => range.first),
  ).toEqual([1, 4, 6]);
  expect(
    analysisTargets(doc, {
      ...plan,
      kind: 'summary',
      scope: 'section',
      index: 8,
    })[0].first,
  ).toBe(6);
  const targets = analysisTargets(doc, plan);
  expect(
    analysisBatches(doc, targets, READING.analysis).map(group =>
      group.map(range => range.first),
    ),
  ).toEqual([[2, 3], [5], [8]]);
  expect(sections({...doc, blocks: doc.blocks.slice(2, 4)})).toEqual([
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
  expect(() => result('b0', 'b0')).toThrow('解析结果不完整');
  expect(() => result('b3')).toThrow('解析结果不完整');
  expect(() => parseAnalysis('{"items":', inputs)).toThrow('解析结果不完整');
});
it('暂停丢弃迟到的结果，重启后复用已保存的块，隔离版本与显示偏好', async () => {
  stream
    .mockImplementationOnce(options => respond(options))
    .mockImplementationOnce(options => {
      pauseAnalysis();
      return respond(options);
    });
  await runAnalysis(doc, plan);
  expect(useAnalysis.getState().progress).toMatchObject({
    done: 2,
    status: 'paused',
  });
  await setContentMode('r', 'summary', 'hidden');
  useContent.setState({}, true);
  const state = await loadContent('r');
  expect(state.modes).toEqual({summary: 'hidden', explanation: 'expanded'});
  expect(state.pending).toHaveLength(1);
  expect((await previewAnalysis({...doc, revision: 'new'}, plan)).reused).toBe(
    0,
  );
  await runAnalysis(doc, plan, {resume: state.pending[0]});
  expect(stream).toHaveBeenCalledTimes(4);
  expect((await loadContent('r')).pending).toEqual([]);
  expect(useAnalysis.getState().progress).toMatchObject({
    done: 4,
    status: 'completed',
  });
  await runAnalysis(doc, plan);
  expect(stream).toHaveBeenCalledTimes(4);
});
it('部分缺失只重试失败段落，停止任务保留结果并可独立删除', async () => {
  stream
    .mockImplementationOnce(options => respond(options, ['b3']))
    .mockImplementationOnce(options => respond(options, []));
  await runAnalysis(doc, plan);
  expect(useAnalysis.getState().progress).toMatchObject({
    done: 3,
    failed: 1,
    status: 'partial',
  });
  expect(
    (await previewAnalysis(doc, plan)).missing.map(range => range.first),
  ).toEqual([2]);
  const state = await loadContent('r');
  await cancelAnalysis('r', state.pending[0]);
  await removeAnalysis('r', Object.values(state.items)[0]);
  useContent.setState({}, true);
  expect((await loadContent('r')).pending).toHaveLength(0);
  expect((await previewAnalysis(doc, plan)).reused).toBe(2);
});
it('长章节分层归纳，禁用工具，中文提示，截断时不提交', async () => {
  const client = analysisClient(new AbortController().signal);
  const text = 'A'.repeat(READING.analysis.summaryChars + 1);
  await client.generate(
    {...doc, blocks: [{kind: 'paragraph', text, section: ''}]},
    'summary',
    [{first: 0, last: 0, start: 0, end: text.length}],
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
  await runAnalysis(doc, {...plan, scope: 'block', index: 2});
  expect((await loadContent('r')).items).toEqual({});
});
it('工具只返回待确认计划，不会自动发起模型请求', async () => {
  const tool = readerTool(
    new Map([['r', {revision_id: 'r', document_id: 'd', title: 'Paper'}]]),
    new Map(),
    {author: 'assistant', conversationId: 'c', groupId: 'g'},
  );
  const context = {callId: 'call', signal: new AbortController().signal};
  const input = {op: 'start_task', scope: 'document', content_kind: 'summary'};
  const result = await tool.execute(input, context);
  expect(JSON.parse(result.text)).toMatchObject({
    status: 'awaiting_confirmation',
    total: 3,
  });
  expect(stream).not.toHaveBeenCalled();
  await expect(
    tool.execute({...input, revision_id: 'other'}, context),
  ).rejects.toThrow('已关联');
  await runAnalysis(doc, plan);
  const contents = await tool.execute({op: 'contents'}, context);
  expect(JSON.parse(contents.text).contents).toHaveLength(4);
});
