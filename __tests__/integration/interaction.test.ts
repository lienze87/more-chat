import {chunk, lastStreamOptions, setup} from '../support/chatEngine';
import {
  loadGeneratedHtml,
  createPageTools,
  type Observation,
  type ReadPage,
} from '../../src/features/interaction/pageTools';
import {createPageBridge} from '../../src/features/interaction/pageBridge';
import {INTERACTION_LIMITS} from '../../src/config/appConfig';

import {fileStorage} from '../../src/adapters/files/fileStorage';

const snapshot: Observation = {
  version: 1,
  text: '周六 周日',
  result: 'observed',
  controls: [{ref: 1, name: '周六', type: 'button', disabled: false}],
};

const click = {
  index: 0,
  id: 'step',
  type: 'function' as const,
  function: {
    name: 'page_action',
    arguments: JSON.stringify({version: 1, action: 'click', ref: 1}),
  },
};

describe('互动页面', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('matches a successful write to its exact workspace content before opening', async () => {
    const path = 'workspace/demo.html';
    const content = '<button>周六</button>';
    const write = {
      id: 'write',
      name: 'write_file',
      status: 'completed' as const,
      argumentsText: JSON.stringify({path, content}),
    };
    await fileStorage.write(path, content);
    await expect(loadGeneratedHtml(write)).resolves.toEqual({path, content});
    await fileStorage.write(path, '<button>周日</button>');
    await expect(loadGeneratedHtml(write)).rejects.toThrow('已变更');
    await expect(
      loadGeneratedHtml({...write, status: 'failed'}),
    ).rejects.toThrow('已变更');
  });

  it('refreshes stale references and rejects script arguments before dispatch', async () => {
    const read = jest.fn().mockResolvedValue({...snapshot, version: 3});
    const tools = createPageTools({...snapshot, version: 2}, read);
    const signal = new AbortController().signal;
    const call = {
      id: 'old',
      name: 'page_action',
      argumentsText: click.function.arguments,
    };
    const result = await tools.execute(call, signal);
    expect(JSON.parse(result.text).result).toBe('stale');
    expect(read).toHaveBeenCalledWith(undefined, signal);
    await expect(
      tools.execute(
        {
          ...call,
          argumentsText: JSON.stringify({
            version: 3,
            action: 'click',
            ref: 1,
            script: 'invalid',
          }),
        },
        signal,
      ),
    ).rejects.toThrow('参数无效');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('only exposes page actions and replays the observed result before the next answer', async () => {
    const {engine, client} = await setup();
    const read = jest
      .fn<ReturnType<ReadPage>, Parameters<ReadPage>>()
      .mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce({
        ...snapshot,
        version: 2,
        text: '周六 4 场',
        result: 'changed',
      });
    const controller = new AbortController();
    const pending = engine.sendMessage('c1', '看周六', {
      controller,
      read,
      assistantId: 'a1',
    });
    const first = await lastStreamOptions(client);
    expect(first.request.tools?.map(t => t.function.name)).toEqual([
      'page_action',
    ]);
    expect(first.request.messages.at(-1)?.content).toContain('周六 周日');
    first.onChunk(chunk({tool_calls: [click]}, 'tool_calls'));
    first.onDone();
    const second = await lastStreamOptions(client);
    expect(read).toHaveBeenLastCalledWith(
      {action: 'click', ref: 1, version: 1},
      controller.signal,
    );
    expect(second.request.messages.at(-1)).toMatchObject({
      role: 'tool',
      tool_call_id: 'step',
      content: expect.stringContaining('周六 4 场'),
    });
    second.onChunk(chunk({content: '有 4 场。'}, 'stop'));
    second.onDone();
    await pending;
    await expect(engine.regenerateFrom('c1', 'a1')).rejects.toThrow('一起操作');
  });

  it('takes a new instruction during cancellation and ignores late stream callbacks', async () => {
    const {engine, client, abort} = await setup();
    const controller = new AbortController();
    const read = jest.fn().mockResolvedValue(snapshot);
    const old = engine.sendMessage('c1', '周六', {
      controller,
      read,
      assistantId: 'old',
    });
    const first = await lastStreamOptions(client);
    controller.abort();
    const next = engine.sendMessage('c1', '下午', {
      controller: new AbortController(),
      read: async () => ({...snapshot, version: 2, text: '周日'}),
      assistantId: 'new',
    });
    first.onChunk(chunk({tool_calls: [click]}, 'tool_calls'));
    first.onDone();
    const second = await lastStreamOptions(client);
    expect(abort).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(second.request.messages.at(-1)?.content).toContain('周日');
    second.onDone();
    await Promise.all([old, next]);
    expect(client.streamChatCompletion).toHaveBeenCalledTimes(2);
  });

  it('records an interrupted action as unknown without dispatching it again', async () => {
    const {engine, client} = await setup();
    const controller = new AbortController();
    const bridge = createPageBridge();
    const post = jest.fn();
    const read: ReadPage = (action, signal) =>
      action
        ? bridge.read(action, signal, post, jest.fn())
        : Promise.resolve(snapshot);
    const run = engine.sendMessage('c1', '周六', {
      controller,
      read,
      assistantId: 'old',
    });
    const first = await lastStreamOptions(client);
    first.onChunk(chunk({tool_calls: [click]}, 'tool_calls'));
    first.onDone();
    await jest.advanceTimersByTimeAsync(0);
    expect(post).toHaveBeenCalledTimes(1);
    controller.abort();
    bridge.message(
      JSON.stringify({...snapshot, version: post.mock.calls[0][0].version}),
    );
    await run;
    const facts = await engine.readConversationFacts('c1');
    expect(facts.events.map(e => e.payload)).toContainEqual(
      expect.objectContaining({type: 'tool.ended', outcome: 'unknown'}),
    );
    expect(client.streamChatCompletion).toHaveBeenCalledTimes(1);
  });

  it('drops stale and malformed replies, cancels an outstanding action and bounds waiting', async () => {
    const bridge = createPageBridge();
    const controller = new AbortController();
    const post = jest.fn();
    const timeout = jest.fn();
    const first = bridge.read(undefined, controller.signal, post, timeout);
    controller.abort();
    await expect(first).rejects.toThrow('取消');
    const second = bridge.read(
      undefined,
      new AbortController().signal,
      post,
      timeout,
    );
    const version = post.mock.calls[1][0].version;
    bridge.message(JSON.stringify({...snapshot, version: version - 1}));
    bridge.message(JSON.stringify({...snapshot, version, extra: 'untrusted'}));
    bridge.message(JSON.stringify({...snapshot, version, text: '用户操作后'}));
    await expect(second).resolves.toMatchObject({text: '用户操作后'});
    const third = bridge.read(
      undefined,
      new AbortController().signal,
      post,
      timeout,
    );
    jest.advanceTimersByTime(INTERACTION_LIMITS.timeoutMs);
    await expect(third).rejects.toThrow('超时');
    expect(timeout).toHaveBeenCalledTimes(1);
  });
});
