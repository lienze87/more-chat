import type {StreamChatOptions} from '../../src/adapters/api/chatClient';
import type {AssistantMessage} from '../../src/domain/chat/types';
import {DEFAULT_SETTINGS} from '../../src/domain/settings/types';
import {createAssistantMessage} from '../../src/features/chat/streamReducer';
import {
  assistantOf,
  chunk,
  conversation,
  lastStreamOptions,
  setup,
  testFiles,
  turnsOf,
} from '../support/chatEngine';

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

  it('describes only the enabled web tools in the env snapshot', async () => {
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

  it('declares only the web tools enabled in settings', async () => {
    const {client, engine, settings} = await setup();
    settings.useSettingsStore.setState({
      settings: {...DEFAULT_SETTINGS, webSearch: false},
    });

    const pending = engine.sendMessage('c1', '你好');
    const options = await lastStreamOptions(client);
    const names = (options.request.tools ?? []).map(tool => tool.function.name);
    expect(names).not.toContain('web_search');
    expect(names).toContain('web_fetch');

    options.onDone();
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
    ).toMatchObject({
      status: 'complete',
      content: '当前回复',
    });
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

  it('loads skill instructions and continues through text and image tool rounds', async () => {
    const samplePng =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGhsAAAAASUVORK5CYII=';
    const {client, chat, engine, skills, abort} = await setup();
    testFiles().set(
      'skills/notes/SKILL.md',
      '---\nname: notes\ndescription: 整理笔记\n---\n# 整理笔记',
    );
    testFiles().set('skills/notes/example.png', samplePng);

    const pending = engine.sendMessage('c1', '请整理笔记');
    const first = await lastStreamOptions(client);
    expect(first.request.messages[0].content).toContain(
      'skills/notes/SKILL.md',
    );
    // 目录在每轮开始时重扫，测试只把文件放进存储，不预置 store。
    expect(skills.useSkillsStore.getState().skills).toEqual([
      {name: 'notes', description: '整理笔记', enabled: true},
    ]);
    expect(first.request.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'function',
          function: expect.objectContaining({name: 'read_file'}),
        }),
        expect.objectContaining({
          type: 'function',
          function: expect.objectContaining({name: 'web_search'}),
        }),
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
