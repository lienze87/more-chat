import type {
  AssistantMessage,
  AssistantSegment,
  ClientToolCall,
} from '../../src/domain/chat/types';
import {createAssistantMessage} from '../../src/features/chat/streamReducer';
import {
  groupToolProcess,
  toBlocks,
} from '../../src/ui/components/assistantTimeline';

const message = (segments: AssistantSegment[]): AssistantMessage => ({
  ...createAssistantMessage('m1', 1),
  segments,
});

const webSearchCall: ClientToolCall = {
  index: 0,
  id: 'search_1',
  name: 'web_search',
  argumentsText: '{"query":"天气"}',
  status: 'completed',
  result: JSON.stringify({
    query: '天气',
    results: [{title: '天气', url: 'https://example.com'}],
  }),
};

const toolSegment = (call = webSearchCall): AssistantSegment => ({
  kind: 'client_tool',
  id: call.id,
  call,
});

describe('toBlocks', () => {
  it('merges adjacent thinking segments and keeps their duration', () => {
    const blocks = toBlocks(
      message([
        {
          kind: 'thinking',
          id: 't1',
          step: 0,
          text: '先想',
          startedAt: 10,
        },
        {
          kind: 'thinking',
          id: 't2',
          step: 0,
          text: '再想',
          done: true,
          startedAt: 10,
          endedAt: 20,
        },
        {kind: 'text', id: 'x', text: '答案'},
      ]),
    );

    expect(blocks).toEqual([
      {
        kind: 'thinking',
        text: '先想\n\n再想',
        streaming: false,
        startedAt: 10,
        endedAt: 20,
      },
      {kind: 'text', text: '答案', segmentIndex: 2},
    ]);
  });

  it('keeps thinking around a web tool as separate blocks', () => {
    const blocks = toBlocks(
      message([
        {kind: 'thinking', id: 't1', step: 0, text: 'a', startedAt: 1},
        toolSegment(),
        {kind: 'thinking', id: 't2', step: 1, text: 'b', startedAt: 2},
        {kind: 'text', id: 'x', text: '答案'},
      ]),
    );

    expect(blocks.map(block => block.kind)).toEqual([
      'thinking',
      'web_tool',
      'thinking',
      'text',
    ]);
  });

  it('marks an unfinished thinking segment as streaming', () => {
    const [thinking] = toBlocks(
      message([
        {kind: 'thinking', id: 't1', step: 0, text: '思考中', startedAt: 1},
      ]),
    );

    expect(thinking).toMatchObject({kind: 'thinking', streaming: true});
  });

  it('preserves non-web client tool segments in timeline order', () => {
    const blocks = toBlocks(
      message([
        {kind: 'text', id: 'x', text: '先说明'},
        {
          kind: 'client_tool',
          id: 'call_1',
          call: {
            id: 'call_1',
            name: 'read_file',
            argumentsText: '{}',
            status: 'completed',
          },
        },
      ]),
    );

    expect(blocks.map(block => block.kind)).toEqual(['text', 'client_tool']);
  });
});

describe('groupToolProcess', () => {
  it('groups thinking and web tools before the answer into one process', () => {
    const blocks = toBlocks(
      message([
        {kind: 'thinking', id: 't1', step: 0, text: '搜索一下', startedAt: 1},
        toolSegment(),
        {kind: 'text', id: 'x', text: '答案'},
      ]),
    );

    expect(groupToolProcess(blocks)).toEqual([
      {
        kind: 'process',
        steps: [
          expect.objectContaining({kind: 'thinking'}),
          expect.objectContaining({kind: 'web_tool'}),
        ],
      },
      {kind: 'text', text: '答案', segmentIndex: 2},
    ]);
  });

  it('leaves thinking-only sections unwrapped', () => {
    const blocks = toBlocks(
      message([
        {kind: 'thinking', id: 't1', step: 0, text: '只想', startedAt: 1},
        {kind: 'text', id: 'x', text: '答案'},
      ]),
    );

    expect(groupToolProcess(blocks).map(block => block.kind)).toEqual([
      'thinking',
      'text',
    ]);
  });

  it('keeps text outside the process group', () => {
    const blocks = toBlocks(
      message([
        {kind: 'text', id: 'x', text: '先说明'},
        toolSegment(),
        {kind: 'text', id: 'y', text: '后说明'},
      ]),
    );

    expect(groupToolProcess(blocks).map(block => block.kind)).toEqual([
      'text',
      'process',
      'text',
    ]);
  });
});

it('下载前后的查阅和思考共用一个过程，文件操作分隔过程且失败记录可回放', () => {
  const call = {...webSearchCall, name: 'document'};
  const blocks = toBlocks(
    message([
      toolSegment(call),
      {
        kind: 'thinking',
        id: 'reason',
        step: 1,
        text: '比较两个段落',
        startedAt: 1,
        done: true,
      },
      toolSegment({...call, id: 'download', name: 'download'}),
      toolSegment({...call, id: 'second'}),
      toolSegment({...call, id: 'failed', status: 'failed', error: '无法读取'}),
      toolSegment({...call, id: 'file', name: 'read_file'}),
      toolSegment({...call, id: 'last'}),
    ]),
  );
  const groups = groupToolProcess(blocks);
  expect(groups).toMatchObject([
    {kind: 'client_tool', call: {id: 'download'}},
    {
      kind: 'process',
      steps: [
        {kind: 'document_tool'},
        {kind: 'thinking'},
        {kind: 'document_tool'},
        {kind: 'document_tool', call: {status: 'failed'}},
      ],
    },
    {kind: 'client_tool', call: {id: 'file'}},
    {kind: 'process', steps: [{kind: 'document_tool', call: {id: 'last'}}]},
  ]);
});
