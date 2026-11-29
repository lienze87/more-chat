import type {StreamChatOptions} from '../src/adapters/api/chatClient';
import {
  assistantOf,
  chunk,
  lastStreamOptions,
  setup,
  turnsOf,
} from '../test-support/chatEngine';

describe('chatEngine persistence', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('does not send a request if its input cannot be committed', async () => {
    const {client, chat, engine, storage} = await setup();
    storage.logStorage.append.mockRejectedValueOnce(new Error('disk full'));
    await expect(engine.sendMessage('c1', '未提交的输入')).rejects.toThrow(
      '写入失败',
    );
    expect(client.streamChatCompletion).not.toHaveBeenCalled();
    expect(chat.useChatStore.getState().conversations[0].messages).toEqual([]);
  });

  it('preserves a manual title queued during the initial send after reload', async () => {
    const {client, chat, engine} = await setup();
    const send = engine.sendMessage('c1', 'First question');
    const rename = chat.useChatStore
      .getState()
      .renameConversation('c1', 'Manual title');
    const options = await lastStreamOptions(client);
    options.onChunk(chunk({content: 'Answer'}, 'stop'));
    options.onDone();
    await Promise.all([send, rename]);
    await chat.useChatStore.getState().hydrate();

    expect(chat.useChatStore.getState().conversations[0]).toMatchObject({
      title: 'Manual title',
      titleSource: 'user',
    });
  });

  it('preserves a manual title queued as the model round ends', async () => {
    const {client, chat, engine, storage} = await setup();
    const append = storage.logStorage.append.getMockImplementation();
    if (!append) throw new Error('Missing log storage mock');
    let rename: Promise<void> | undefined;
    storage.logStorage.append.mockImplementation(async (name, line) => {
      if (line.includes('"type":"model.ended"')) {
        rename = chat.useChatStore
          .getState()
          .renameConversation('c1', 'Manual title');
      }
      await append(name, line);
    });

    const send = engine.sendMessage('c1', 'First question');
    const options = await lastStreamOptions(client);
    options.onChunk(chunk({content: 'Answer', title: 'Model title'}, 'stop'));
    options.onDone();
    await send;
    expect(rename).toBeDefined();
    await rename;
    await chat.useChatStore.getState().hydrate();

    expect(chat.useChatStore.getState().conversations[0]).toMatchObject({
      title: 'Manual title',
      titleSource: 'user',
    });
  });

  it('terminates the model request immediately when a background flush fails', async () => {
    const {client, chat, engine, storage, abort} = await setup();
    const send = engine
      .sendMessage('c1', 'First question')
      .catch((error: unknown) => error);
    const options = await lastStreamOptions(client);
    storage.logStorage.append.mockRejectedValueOnce(new Error('disk full'));
    options.onChunk(chunk({content: 'Partial answer'}));

    await expect(engine.flushChatStream()).rejects.toThrow('对话日志写入失败');
    await jest.advanceTimersByTimeAsync(0);
    expect(chat.useChatStore.getState().streaming).toBeNull();
    expect(abort).toHaveBeenCalledTimes(1);
    expect(await send).toMatchObject({inputCommitted: true});
  });

  it('projects tool and retry diagnostics from the raw log without exporting contents', async () => {
    const {client, chat, engine, diagnostics, storage} = await setup();
    const send = engine.sendMessage('c1', 'private prompt');
    const first = await lastStreamOptions(client);
    let next!: (stream: StreamChatOptions) => void;
    const followup = new Promise<StreamChatOptions>(resolve => {
      next = resolve;
    });
    client.streamChatCompletion.mockImplementationOnce(stream => {
      next(stream);
      return {abort: jest.fn()};
    });
    first.onChunk({
      ...chunk(
        {
          tool_calls: [
            {
              index: 0,
              id: 'provider-id',
              function: {
                name: 'read_file',
                arguments: '{"path":"skills/notes/missing.md"}',
              },
            },
          ],
        },
        'tool_calls',
      ),
      usage: {total_tokens: 14},
    });
    first.onDone();
    const second = await followup;
    second.onDiagnostics?.({
      outcome: 'http_error',
      invalidEvents: 1,
      httpStatus: 429,
      requestId: 'req-1',
      errorCode: 'rate_limit_exceeded',
    });
    second.onError(new Error('private transport error'));
    await send;

    const assistantId = assistantOf(chat).id;
    const retry = engine.retryFailedReply('c1', assistantId);
    const retryStream = await lastStreamOptions(client);
    retryStream.onChunk(chunk({content: 'private reply'}, 'stop'));
    retryStream.onDiagnostics?.({
      outcome: 'done',
      invalidEvents: 0,
      httpStatus: 200,
      requestId: 'req-2',
    });
    retryStream.onDone();
    await retry;

    const exported = await diagnostics.buildConversationDiagnostics('c1');
    const events = exported
      .trim()
      .split('\n')
      .slice(1)
      .map(line => JSON.parse(line) as {payload: {runId: string}});
    const firstRunId = events[0].payload.runId;
    expect(
      events
        .filter(event => event.payload.runId === firstRunId)
        .map(event => event.payload),
    ).toMatchObject([
      {
        type: 'run.started',
        operation: 'send',
        assistantId,
        model: expect.any(String),
        appVersion: expect.any(String),
        platform: expect.stringMatching(/^(android|ios|web)$/),
      },
      {type: 'model.started', round: 0},
      {
        type: 'model.ended',
        round: 0,
        usage: {totalTokens: 14},
        finishReason: 'tool_calls',
      },
      {type: 'tool.started', toolCallId: 'provider-id', toolName: 'read_file'},
      {
        type: 'tool.ended',
        toolCallId: 'provider-id',
        outcome: 'failed',
        failureKind: 'file_tool',
      },
      {type: 'model.started', round: 1},
      {
        type: 'model.ended',
        round: 1,
        outcome: 'http_error',
        httpStatus: 429,
        requestId: 'req-1',
        errorCode: 'rate_limit_exceeded',
        invalidEvents: 1,
      },
      {type: 'run.ended', outcome: 'error'},
    ]);
    expect(
      events
        .filter(event => event.payload.runId !== firstRunId)
        .map(event => event.payload),
    ).toMatchObject([
      {
        type: 'run.started',
        operation: 'retry',
        assistantId,
        model: expect.any(String),
        appVersion: expect.any(String),
        platform: expect.stringMatching(/^(android|ios|web)$/),
      },
      {type: 'model.started', round: 0},
      {
        type: 'model.ended',
        round: 0,
        outcome: 'done',
        finishReason: 'stop',
        requestId: 'req-2',
      },
      {type: 'run.ended', outcome: 'complete'},
    ]);
    expect(exported).not.toMatch(/private|sk-test|missing.md/);
    expect([...storage.files.values()].join('')).toContain('private reply');
  });

  it('does not continue the model after a tool result fails to commit', async () => {
    const {client, engine, storage, chat} = await setup();
    const append = storage.logStorage.append.getMockImplementation();
    if (!append) throw new Error('Missing log storage mock');
    storage.logStorage.append.mockImplementation(async (name, line) => {
      if (line.includes('"type":"tool.ended"')) throw new Error('disk full');
      await append(name, line);
    });
    const pending = engine.sendMessage('c1', '读文件');
    const first = await lastStreamOptions(client);
    first.onChunk(
      chunk(
        {
          tool_calls: [
            {
              index: 0,
              id: 'read',
              function: {
                name: 'read_file',
                arguments: '{"path":"skills/notes/missing.md"}',
              },
            },
          ],
        },
        'tool_calls',
      ),
    );
    first.onDone();
    await expect(pending).rejects.toMatchObject({inputCommitted: true});
    expect(client.streamChatCompletion).toHaveBeenCalledTimes(1);
    storage.logStorage.append.mockImplementation(append);
    await chat.useChatStore.getState().hydrate();
    expect(assistantOf(chat)).toMatchObject({
      status: 'aborted',
      clientToolCalls: [{id: 'read', error: '工具调用已中断，执行结果未知。'}],
    });
  });

  it('can delete a conversation after a write failure blocked its log', async () => {
    const {client, engine, storage, chat} = await setup();
    const append = storage.logStorage.append.getMockImplementation();
    if (!append) throw new Error('Missing log storage mock');
    storage.logStorage.append.mockImplementation(async (name, line) => {
      if (line.includes('"type":"tool.ended"')) throw new Error('disk full');
      await append(name, line);
    });
    const pending = engine.sendMessage('c1', '读文件');
    const first = await lastStreamOptions(client);
    first.onChunk(
      chunk(
        {
          tool_calls: [
            {
              index: 0,
              id: 'read',
              function: {
                name: 'read_file',
                arguments: '{"path":"skills/notes/missing.md"}',
              },
            },
          ],
        },
        'tool_calls',
      ),
    );
    first.onDone();
    await expect(pending).rejects.toMatchObject({inputCommitted: true});

    storage.logStorage.append.mockImplementation(append);
    await expect(engine.deleteConversation('c1')).resolves.toBeUndefined();
    expect(chat.useChatStore.getState().conversations).toEqual([]);
    expect(storage.files.size).toBe(0);
  });

  it('returns operation errors and validation failures and replays them after restore', async () => {
    const {client, chat, engine, abort} = await setup();
    const pending = engine.sendMessage('c1', '读文件');
    const first = await lastStreamOptions(client);
    const followupRequest = new Promise<StreamChatOptions>(resolve => {
      client.streamChatCompletion.mockImplementationOnce(
        (opts: StreamChatOptions) => {
          resolve(opts);
          return {abort};
        },
      );
    });
    first.onChunk(
      chunk(
        {
          tool_calls: [
            {
              index: 0,
              id: 'missing',
              function: {
                name: 'read_file',
                arguments: '{"path":"skills/notes/missing.md"}',
              },
            },
            {
              index: 1,
              id: 'invalid',
              function: {
                name: 'write_file',
                arguments: '{"path":"workspace/out.md","content":42}',
              },
            },
          ],
        },
        'tool_calls',
      ),
    );
    first.onDone();

    const second = await followupRequest;
    const operationError = {
      role: 'tool',
      tool_call_id: 'missing',
      content: JSON.stringify({
        type: 'error',
        message: '文件不存在：skills/notes/missing.md',
      }),
    };
    const validationError = {
      role: 'tool',
      tool_call_id: 'invalid',
      content: expect.stringContaining(
        '错误：工具参数无效：content 必须是字符串',
      ),
    };
    expect(turnsOf(second).slice(-2)).toEqual([
      operationError,
      validationError,
    ]);
    second.onChunk(chunk({content: '文件没有找到。'}, 'stop'));
    second.onDone();
    await pending;
    expect(assistantOf(chat).segments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'client_tool',
          call: expect.objectContaining({id: 'missing', status: 'failed'}),
        }),
      ]),
    );

    await chat.useChatStore.getState().hydrate();
    const nextTurn = engine.sendMessage('c1', '继续');
    const third = await lastStreamOptions(client);
    expect(turnsOf(third)).toEqual(
      expect.arrayContaining([operationError, validationError]),
    );
    third.onDone();
    await nextTurn;
  });
});
