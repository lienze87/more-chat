import type {StreamChatOptions} from '../../src/adapters/api/chatClient';
import {
  assistantOf,
  chunk,
  lastStreamOptions,
  setup,
  turnsOf,
} from '../support/chatEngine';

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
