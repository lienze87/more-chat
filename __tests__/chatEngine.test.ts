import type {ConversationEventInput} from '../src/domain/chat/conversationEvent';
import type {createLogStorageMock} from '../test-support/conversationLogStorage';
import type {StreamChatOptions} from '../src/adapters/api/chatClient';
import type {ChunkDelta, ChatCompletionChunk} from '../src/adapters/api/types';
import type {AssistantMessage, Conversation} from '../src/domain/chat/types';
import {DEFAULT_SETTINGS} from '../src/domain/settings/types';
import {createAssistantMessage} from '../src/features/chat/streamReducer';

jest.mock('../src/adapters/api/chatClient', () => ({
  streamChatCompletion: jest.fn(),
}));

jest.mock('../src/adapters/data/conversationLog/storage', () =>
  jest
    .requireActual('../test-support/conversationLogStorage')
    .createLogStorageMock(),
);

type EngineModule = typeof import('../src/features/chat/chatEngine');
type StoreModule = typeof import('../src/features/chat/chatStore');
type SettingsModule = typeof import('../src/features/settings/settingsStore');
type ClientModule = {streamChatCompletion: jest.Mock};
type ErrorsModule = typeof import('../src/adapters/api/errors');

interface Modules {
  client: ClientModule;
  engine: EngineModule;
  chat: StoreModule;
  settings: SettingsModule;
  errors: ErrorsModule;
  storage: ReturnType<typeof createLogStorageMock>;
  diagnostics: typeof import('../src/features/chat/exportConversationJournal');
  skills: typeof import('../src/features/extensions/skillsStore');
}

/**
 * 每个用例拿一份全新的模块实例。
 *
 * chatEngine 的运行态（activeRun / pendingChunks / flushTimer）是模块级变量，
 * 不隔离就会串味；隔离同时也保证了这是“黑盒”特征测试：用例只通过
 * sendMessage / stopStreaming / regenerateFrom 三个公开入口驱动。
 */
function loadModules(): Modules {
  const modules = {} as Modules;
  jest.isolateModules(() => {
    modules.client = jest.requireMock<ClientModule>(
      '../src/adapters/api/chatClient',
    );
    modules.engine = jest.requireActual<EngineModule>(
      '../src/features/chat/chatEngine',
    );
    modules.chat = jest.requireActual<StoreModule>(
      '../src/features/chat/chatStore',
    );
    modules.settings = jest.requireActual<SettingsModule>(
      '../src/features/settings/settingsStore',
    );
    modules.errors = jest.requireActual<ErrorsModule>(
      '../src/adapters/api/errors',
    );
    modules.storage = jest.requireMock(
      '../src/adapters/data/conversationLog/storage',
    );
    modules.diagnostics = jest.requireActual(
      '../src/features/chat/exportConversationJournal',
    );
    modules.skills = jest.requireActual(
      '../src/features/extensions/skillsStore',
    );
  });
  return modules;
}

const conversation = (overrides: Partial<Conversation> = {}): Conversation => ({
  id: 'c1',
  title: '新对话',
  titleSource: 'fallback',
  createdAt: 1,
  updatedAt: 1,
  messages: [],
  ...overrides,
});

const chunk = (delta: ChunkDelta, finish?: string): ChatCompletionChunk => ({
  id: 'cmpl',
  choices: [{index: 0, delta, finish_reason: finish ?? null}],
});

async function setup(
  options: {apiKey?: string; conversation?: Conversation} = {},
) {
  const modules = loadModules();
  const fixture = options.conversation ?? conversation();
  const {id: conversationId, title, titleSource, createdAt} = fixture;
  const lines: string[] = [];
  const add = (payload: ConversationEventInput) => {
    lines.push(
      JSON.stringify({
        schemaVersion: 1,
        conversationId,
        position: lines.length + 1,
        occurredAt: createdAt,
        payload,
      }),
    );
  };
  add({type: 'conversation.created', title, titleSource, createdAt});
  for (let index = 0; index < fixture.messages.length; index += 2) {
    const user = fixture.messages[index];
    const assistant = fixture.messages[index + 1];
    if (user.role !== 'user' || assistant?.role !== 'assistant')
      throw new Error('Invalid test conversation');
    const runId = `seed-${index}`;
    add({
      type: 'run.started',
      runId,
      assistantId: assistant.id,
      operation: {kind: 'send', user},
      model: 'fixture',
      appVersion: 'test',
      platform: 'android',
    });
    add({type: 'model.started', runId, round: 0});
    add({
      type: 'model.delta_batch',
      runId,
      round: 0,
      chunks: [{at: createdAt, chunk: chunk({content: assistant.content})}],
    });
    add({type: 'model.ended', runId, round: 0, outcome: 'done'});
    add({type: 'run.ended', runId, outcome: 'complete'});
  }
  modules.storage.files.set(
    `${conversationId}.1.jsonl`,
    lines.join('\n') + '\n',
  );
  await modules.chat.useChatStore.getState().hydrate();
  modules.settings.useSettingsStore.setState({
    settings: {...DEFAULT_SETTINGS},
    apiKey: options.apiKey ?? 'sk-test',
    hydrated: true,
  });

  const abort = jest.fn();
  modules.client.streamChatCompletion.mockImplementation(() => ({abort}));
  return {...modules, abort};
}

const lastStreamOptions = async (
  client: ClientModule,
): Promise<StreamChatOptions> => {
  await jest.advanceTimersByTimeAsync(0);
  const {calls} = client.streamChatCompletion.mock;
  return calls[calls.length - 1][0] as StreamChatOptions;
};

/** 系统提示词固定在最前，比较对话轮次时把它排除掉。 */
const turnsOf = (options: StreamChatOptions) =>
  options.request.messages.filter(message => message.role !== 'system');

const assistantOf = (
  chat: StoreModule,
  conversationId = 'c1',
): AssistantMessage => {
  const target = chat.useChatStore
    .getState()
    .conversations.find(item => item.id === conversationId);
  const message = target?.messages.find(item => item.role === 'assistant');
  if (!message || message.role !== 'assistant') {
    throw new Error('assistant message not found');
  }
  return message;
};

describe('chatEngine', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('refuses to send without an API key', async () => {
    const {client, engine} = await setup({apiKey: '   '});

    // 错误类来自隔离后的模块实例，用 name 判断而不是 instanceof。
    await expect(engine.sendMessage('c1', '你好')).rejects.toMatchObject({
      name: 'MissingApiKeyError',
    });
    expect(client.streamChatCompletion).not.toHaveBeenCalled();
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

  it('ignores empty input', async () => {
    const {client, engine} = await setup();

    await engine.sendMessage('c1', '   ');

    expect(client.streamChatCompletion).not.toHaveBeenCalled();
  });

  it('appends the user turn and a streaming placeholder before requesting', async () => {
    const {client, chat, engine} = await setup();

    const pending = engine.sendMessage('c1', ' 你好 ');
    const options = await lastStreamOptions(client);

    const messages = chat.useChatStore.getState().conversations[0].messages;
    expect(messages.map(message => message.role)).toEqual([
      'user',
      'assistant',
    ]);
    expect(messages[0].content).toBe('你好');
    expect((messages[1] as AssistantMessage).status).toBe('streaming');
    expect(chat.useChatStore.getState().streaming).toEqual({
      conversationId: 'c1',
      messageId: messages[1].id,
    });

    // 发送时固化环境快照，请求里同时带上 reminder 与包好的 user_query。
    const userMessage = messages[0];
    const envInfo =
      userMessage.role === 'user' ? userMessage.envInfo : undefined;
    expect(envInfo).toContain('<env_info>');
    expect(envInfo).toContain('可用工具: 联网搜索、阅读链接');

    expect(options.request.stream).toBe(true);
    expect(options.request.messages[0].role).toBe('system');
    expect(options.request.messages[1]).toEqual({
      role: 'latest_reminder',
      content: expect.stringContaining(',App,中文'),
    });
    expect(options.request.messages[2]).toEqual({
      role: 'user',
      content: expect.stringContaining('<user_query>\n你好\n</user_query>'),
    });
    expect(options.request.title).toEqual({enabled: true});

    options.onDone();
    await pending;
  });

  it('describes only the enabled server tools in the env snapshot', async () => {
    const {client, chat, engine, settings} = await setup();
    settings.useSettingsStore.setState({
      settings: {...DEFAULT_SETTINGS, webSearch: false, readUrl: false},
    });

    const pending = engine.sendMessage('c1', '你好');
    await lastStreamOptions(client);
    const userMessage =
      chat.useChatStore.getState().conversations[0].messages[0];
    expect(userMessage.role).toBe('user');
    const envInfo = userMessage.role === 'user' ? userMessage.envInfo : '';
    expect(envInfo).toContain('可用工具: 本地文件、JavaScript 执行');

    (await lastStreamOptions(client)).onDone();
    await pending;
  });

  it('flushes chunks on a 40ms cadence instead of once per token', async () => {
    const {client, chat, engine} = await setup();

    const pending = engine.sendMessage('c1', '你好');
    const options = await lastStreamOptions(client);

    options.onChunk(chunk({content: '答'}));
    options.onChunk(chunk({content: '案'}));
    expect(assistantOf(chat).content).toBe('');

    await jest.advanceTimersByTimeAsync(50);
    expect(assistantOf(chat).content).toBe('答案');

    options.onDone();
    await pending;
  });

  it('marks the answer complete and adopts the model title', async () => {
    const {client, chat, engine} = await setup();

    const pending = engine.sendMessage('c1', '你好');
    const options = await lastStreamOptions(client);

    options.onChunk(chunk({content: '答案'}));
    options.onChunk(chunk({title: '模型标题'}));
    options.onDone();
    await pending;

    expect(assistantOf(chat).status).toBe('complete');
    expect(chat.useChatStore.getState().streaming).toBeNull();
    expect(chat.useChatStore.getState().conversations[0].title).toBe(
      '模型标题',
    );
    expect(chat.useChatStore.getState().conversations[0].titleSource).toBe(
      'auto',
    );

    // 标题是独立事件：先写首轮兜底标题，再写模型标题，冷启动按事件回显。
    const facts = await chat.readConversationFacts('c1');
    expect(
      facts.events
        .filter(event => event.payload.type === 'conversation.title.updated')
        .map(event => event.payload),
    ).toEqual([
      {
        type: 'conversation.title.updated',
        title: '你好',
        titleSource: 'fallback',
      },
      {
        type: 'conversation.title.updated',
        title: '模型标题',
        titleSource: 'auto',
      },
    ]);
    chat.useChatStore.setState({conversations: []});
    await chat.useChatStore.getState().hydrate();
    expect(chat.useChatStore.getState().conversations[0]).toMatchObject({
      title: '模型标题',
      titleSource: 'auto',
    });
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

  it('marks the answer aborted when the user stops the stream', async () => {
    const {client, chat, engine, abort} = await setup();

    const pending = engine.sendMessage('c1', '你好');
    const options = await lastStreamOptions(client);

    options.onChunk(chunk({content: '半'}));
    engine.stopStreaming();
    expect(abort).toHaveBeenCalledTimes(1);

    options.onDone();
    await pending;

    expect(assistantOf(chat).status).toBe('aborted');
    // 已经流出的内容保留，只是把状态收尾成 aborted。
    expect(assistantOf(chat).content).toBe('半');
    expect(chat.useChatStore.getState().streaming).toBeNull();
  });

  it('surfaces transport failures as a localized error state', async () => {
    const {client, chat, engine, errors} = await setup();

    const pending = engine.sendMessage('c1', '你好');
    const options = await lastStreamOptions(client);

    options.onError(new errors.ApiError('Invalid API key', {status: 401}));
    await pending;

    expect(assistantOf(chat).status).toBe('error');
    expect(assistantOf(chat).error).toBe(
      'API Key 无效或已过期，请在设置中检查。',
    );
    expect(chat.useChatStore.getState().streaming).toBeNull();
  });

  it('releases the run when the transport throws before returning a handle', async () => {
    const {client, chat, engine} = await setup();
    client.streamChatCompletion.mockImplementationOnce(() => {
      throw new Error('请求无法初始化');
    });

    await engine.sendMessage('c1', '第一条');

    expect(assistantOf(chat)).toMatchObject({
      status: 'error',
      error: '请求无法初始化',
    });
    expect(chat.useChatStore.getState().streaming).toBeNull();

    const pending = engine.sendMessage('c1', '第二条');
    (await lastStreamOptions(client)).onDone();
    expect(client.streamChatCompletion).toHaveBeenCalledTimes(2);
    await pending;
  });

  it('ignores late callbacks from an aborted run during the next run', async () => {
    const {client, chat, engine} = await setup();
    const first = engine.sendMessage('c1', '第一条');
    const oldStream = await lastStreamOptions(client);
    engine.stopStreaming();
    await first;

    const second = engine.sendMessage('c1', '第二条');
    const newStream = await lastStreamOptions(client);
    const active = chat.useChatStore.getState().streaming;
    oldStream.onChunk(chunk({content: '过期内容'}));
    oldStream.onDone();
    newStream.onChunk(chunk({content: '当前回复'}));
    expect(chat.useChatStore.getState().streaming).toEqual(active);

    newStream.onDone();
    await second;
    expect(
      chat.useChatStore.getState().conversations[0].messages.at(-1),
    ).toMatchObject({status: 'complete', content: '当前回复'});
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

  it('ends an unsupported client tool call as a retryable failure', async () => {
    const {client, chat, engine} = await setup();
    const pending = engine.sendMessage('c1', '你好');
    const stream = await lastStreamOptions(client);
    stream.onChunk(
      chunk(
        {
          tool_calls: [{index: 0, id: 'call_1', function: {name: 'example'}}],
        },
        'tool_calls',
      ),
    );
    stream.onDone();
    await pending;

    expect(assistantOf(chat)).toMatchObject({
      status: 'error',
      clientToolCalls: [{id: 'call_1', status: 'failed'}],
      segments: [{kind: 'client_tool', call: {status: 'failed'}}],
    });
    expect(chat.useChatStore.getState().streaming).toBeNull();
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

  it('loads skill instructions and continues through text and image tool rounds', async () => {
    const samplePng =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGhsAAAAASUVORK5CYII=';
    const {client, chat, engine, skills, abort} = await setup();
    skills.useSkillsStore.setState({
      skills: [
        {
          name: 'notes',
          description: '整理笔记',
          enabled: true,
          files: {'SKILL.md': '# 整理笔记', 'example.png': samplePng},
        },
      ],
    });

    const pending = engine.sendMessage('c1', '请整理笔记');
    const first = await lastStreamOptions(client);
    expect(first.request.messages[0].content).toContain(
      'skills/notes/SKILL.md',
    );
    expect(first.request.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'function',
          function: expect.objectContaining({name: 'read_file'}),
        }),
        {type: 'deepseek_web_search'},
      ]),
    );

    const finishWithCall = (
      stream: StreamChatOptions,
      name: string,
      path: string,
      reasoning: string,
    ) => {
      const next = new Promise<StreamChatOptions>(resolve => {
        client.streamChatCompletion.mockImplementationOnce(
          (opts: StreamChatOptions) => {
            resolve(opts);
            return {abort};
          },
        );
      });
      stream.onChunk(
        chunk(
          {
            reasoning_content: reasoning,
            tool_calls: [
              {
                index: 0,
                id: name,
                function: {name, arguments: JSON.stringify({path})},
              },
            ],
          },
          'tool_calls',
        ),
      );
      stream.onDone();
      return next;
    };

    const second = await finishWithCall(
      first,
      'read_file',
      'skills/notes/SKILL.md',
      '读取说明',
    );
    expect(second.request.title).toBeUndefined();
    expect(turnsOf(second).slice(-2)).toMatchObject([
      {
        role: 'assistant',
        reasoning_content: '读取说明',
        tool_calls: [{id: 'read_file'}],
      },
      {
        role: 'tool',
        tool_call_id: 'read_file',
        content: expect.stringContaining('# 整理笔记'),
      },
    ]);

    const third = await finishWithCall(
      second,
      'read_image',
      'skills/notes/example.png',
      '查看图片',
    );
    expect(turnsOf(third).slice(-4)).toMatchObject([
      {role: 'assistant', reasoning_content: '读取说明'},
      {role: 'tool', tool_call_id: 'read_file'},
      {
        role: 'assistant',
        reasoning_content: '查看图片',
        tool_calls: [{id: 'read_image'}],
      },
      {
        role: 'tool',
        tool_call_id: 'read_image',
        content: [
          {type: 'text'},
          {
            type: 'image_url',
            image_url: {url: `data:image/png;base64,${samplePng}`},
          },
        ],
      },
    ]);
    expect(chat.useChatStore.getState().streaming?.messageId).toBe(
      assistantOf(chat).id,
    );
    third.onChunk(
      chunk({reasoning_content: '总结', content: '笔记已整理'}, 'stop'),
    );
    third.onDone();
    await pending;

    const answer = assistantOf(chat);
    expect(answer).toMatchObject({
      status: 'complete',
      content: '笔记已整理',
      reasoning: '总结',
    });
    expect(answer.toolRounds).toHaveLength(2);
    expect(
      answer.segments.filter(segment => segment.kind === 'client_tool'),
    ).toHaveLength(2);
    expect(chat.useChatStore.getState().conversations[0].messages).toHaveLength(
      2,
    );

    await chat.useChatStore.getState().hydrate();
    expect(assistantOf(chat).toolRounds).toHaveLength(2);
    const followup = engine.sendMessage('c1', '继续');
    const fourth = await lastStreamOptions(client);
    expect(
      fourth.request.messages.find(
        message =>
          message.role === 'tool' && message.tool_call_id === 'read_image',
      ),
    ).toMatchObject({content: '已读取图片 skills/notes/example.png'});
    fourth.onDone();
    await followup;
  });

  it('keeps truncation and refusal apart from normal completion', async () => {
    const truncated = await setup();
    const first = truncated.engine.sendMessage('c1', '你好');
    const firstOptions = await lastStreamOptions(truncated.client);
    firstOptions.onChunk(chunk({content: '半个'}, 'length'));
    firstOptions.onDone();
    await first;
    expect(assistantOf(truncated.chat).truncated).toBe(true);
    expect(assistantOf(truncated.chat).status).toBe('complete');

    const refused = await setup();
    const second = refused.engine.sendMessage('c1', '你好');
    const secondOptions = await lastStreamOptions(refused.client);
    secondOptions.onChunk(chunk({content: '不该出现'}));
    secondOptions.onChunk(chunk({}, 'content_filter'));
    secondOptions.onDone();
    await second;
    expect(assistantOf(refused.chat).status).toBe('refused');
    expect(assistantOf(refused.chat).content).toBe('');
  });

  it('ignores a second send while a run is in flight', async () => {
    const {client, engine, chat} = await setup();

    const pending = engine.sendMessage('c1', '第一条');
    await engine.sendMessage('c1', '第二条');
    await lastStreamOptions(client);

    expect(client.streamChatCompletion).toHaveBeenCalledTimes(1);
    expect(
      chat.useChatStore
        .getState()
        .conversations[0].messages.filter(message => message.role === 'user'),
    ).toHaveLength(1);

    (await lastStreamOptions(client)).onDone();
    await pending;
  });

  it('regenerates the last answer by replaying the user turn', async () => {
    const {client, chat, engine} = await setup({
      conversation: conversation({
        messages: [
          {
            id: 'u1',
            role: 'user',
            envInfo: '<env_info>测试</env_info>',
            reminder: '2026-11-22,星期日,上海,App,中文',
            content: '问题',
            createdAt: 1,
            status: 'complete',
          },
          {
            ...createAssistantMessage('a1', 1),
            content: '旧答案',
            status: 'complete',
            segments: [{kind: 'text', id: 'a1-seg0', text: '旧答案'}],
          },
        ],
      }),
    });

    const pending = engine.regenerateFrom('c1', 'a1');
    const options = await lastStreamOptions(client);

    const messages = chat.useChatStore.getState().conversations[0].messages;
    expect(messages).toHaveLength(2);
    expect(messages[0].id).toBe('u1');
    expect((messages[1] as AssistantMessage).status).toBe('streaming');
    expect(turnsOf(options)).toEqual([
      {role: 'latest_reminder', content: '2026-11-22,星期日,上海,App,中文'},
      {
        role: 'user',
        content:
          '<env_info>测试</env_info>\n\n<user_query>\n问题\n</user_query>',
      },
    ]);

    options.onDone();
    await pending;
  });

  it('regenerating a middle answer drops the turns after it', async () => {
    const {client, chat, engine} = await setup({
      conversation: conversation({
        messages: [
          {
            id: 'u1',
            role: 'user',
            envInfo: '<env_info>测试</env_info>',
            reminder: '2026-11-22,星期日,上海,App,中文',
            content: '第一问',
            createdAt: 1,
            status: 'complete',
          },
          {
            ...createAssistantMessage('a1', 1),
            content: '第一答',
            status: 'complete',
            segments: [{kind: 'text', id: 'a1-seg0', text: '第一答'}],
          },
          {
            id: 'u2',
            role: 'user',
            envInfo: '<env_info>测试</env_info>',
            reminder: '2026-11-22,星期日,上海,App,中文',
            content: '第二问',
            createdAt: 1,
            status: 'complete',
          },
          {
            ...createAssistantMessage('a2', 1),
            content: '第二答',
            status: 'complete',
            segments: [{kind: 'text', id: 'a2-seg0', text: '第二答'}],
          },
        ],
      }),
    });

    const pending = engine.regenerateFrom('c1', 'a1');
    const options = await lastStreamOptions(client);

    // a1 及其之后的 u2 / a2 都被丢弃，只留第一条用户消息 + 新的占位。
    const messages = chat.useChatStore.getState().conversations[0].messages;
    expect(messages.map(message => message.id)).toEqual([
      'u1',
      expect.any(String),
    ]);
    expect(turnsOf(options)).toEqual([
      {role: 'latest_reminder', content: '2026-11-22,星期日,上海,App,中文'},
      {
        role: 'user',
        content:
          '<env_info>测试</env_info>\n\n<user_query>\n第一问\n</user_query>',
      },
    ]);

    options.onDone();
    await pending;
  });

  it('does not regenerate an unknown answer', async () => {
    const {client, engine} = await setup();
    await engine.regenerateFrom('c1', 'missing');
    expect(client.streamChatCompletion).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'retains later turns when retrying a historical failure (success: %s)',
    async succeeds => {
      const {client, chat, engine} = await setup();
      const failed = engine.sendMessage('c1', '第一问');
      const first = await lastStreamOptions(client);
      first.onChunk(chunk({content: '保留这段回复'}));
      first.onError(new Error('网络断开'));
      await failed;

      const later = engine.sendMessage('c1', '第二问');
      const second = await lastStreamOptions(client);
      second.onChunk(chunk({content: '第二答'}, 'stop'));
      second.onDone();
      await later;

      const messages = () =>
        chat.useChatStore.getState().conversations[0].messages;
      const target = messages()[1];
      const laterTurns = messages().slice(2);
      const retry = engine.retryFailedReply('c1', target.id);
      const retryStream = await lastStreamOptions(client);
      expect(
        turnsOf(retryStream)
          .map(turn => turn.content)
          .join(),
      ).not.toContain('第二问');
      if (succeeds) {
        retryStream.onChunk(chunk({content: '新回答'}, 'stop'));
        retryStream.onDone();
      } else {
        retryStream.onError(new Error('再次失败'));
      }
      await retry;

      expect(messages()[1]).toMatchObject({
        id: target.id,
        content: succeeds ? '新回答' : '保留这段回复',
        status: succeeds ? 'complete' : 'error',
      });
      expect(messages().slice(2)).toEqual(laterTurns);
    },
  );

  it('aborts the run when its conversation is deleted, without UI help', async () => {
    const {client, chat, engine, abort} = await setup();

    const pending = engine.sendMessage('c1', '你好');
    await lastStreamOptions(client);
    const deleted = engine.deleteConversation('c1');

    expect(abort).toHaveBeenCalledTimes(1);
    await pending;
    await deleted;
    expect(chat.useChatStore.getState().streaming).toBeNull();
  });

  it('aborts the run when every conversation is cleared', async () => {
    const {client, engine, abort} = await setup();

    const pending = engine.sendMessage('c1', '你好');
    await lastStreamOptions(client);
    const deleted = engine.deleteAllConversations();
    expect(abort).toHaveBeenCalledTimes(1);
    await pending;
    await deleted;
  });

  it('keeps running when an unrelated conversation is deleted', async () => {
    const {client, chat, engine, abort} = await setup();

    const pending = engine.sendMessage('c1', '你好');
    await lastStreamOptions(client);
    await engine.deleteConversation('other');

    expect(abort).not.toHaveBeenCalled();
    expect(chat.useChatStore.getState().streaming).not.toBeNull();

    (await lastStreamOptions(client)).onDone();
    await pending;
  });

  it('does nothing when the conversation is gone', async () => {
    const {client, engine} = await setup();

    await engine.sendMessage('missing', '你好');

    expect(client.streamChatCompletion).not.toHaveBeenCalled();
  });
});
