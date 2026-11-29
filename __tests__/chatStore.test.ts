import {
  commitConversationEvent,
  ensureLaunchConversation,
  readConversationFacts,
  removeAllConversationData,
  removeConversationHistory,
  useChatStore,
} from '../src/features/chat/chatStore';
import {buildApiMessages} from '../src/adapters/api/requestBuilder';
import {buildConversationDiagnostics} from '../src/features/chat/exportConversationJournal';
import type {ConversationEventInput} from '../src/domain/chat/conversationEvent';
import type {createLogStorageMock} from '../test-support/conversationLogStorage';

jest.mock('../src/adapters/data/conversationLog/storage', () =>
  jest
    .requireActual('../test-support/conversationLogStorage')
    .createLogStorageMock(),
);

const {files, logStorage} = jest.requireMock<
  ReturnType<typeof createLogStorageMock>
>('../src/adapters/data/conversationLog/storage');

const store = useChatStore.getState;
const model = {runId: 'run', round: 0};
const secret = 'private content';

async function start() {
  const {id} = await store().createConversation();
  const commit = (payload: ConversationEventInput) =>
    commitConversationEvent(id, payload);
  await commit({
    type: 'run.started',
    assistantId: 'answer',
    operation: {
      kind: 'send',
      user: {
        id: 'user',
        role: 'user',
        status: 'complete',
        createdAt: 1,
        content: secret,
        reminder: 'time',
        envInfo: 'env',
      },
    },
    runId: model.runId,
    model: 'model',
    appVersion: 'test',
    platform: 'android',
  });
  await commit({type: 'model.started', ...model});
  return {id, commit};
}

async function startTool() {
  const session = await start();
  await session.commit({
    type: 'model.delta_batch',
    ...model,
    chunks: [
      {
        at: 1,
        chunk: {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call',
                    function: {name: 'write_file', arguments: secret},
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        },
      },
    ],
  });
  await session.commit({type: 'model.ended', ...model, outcome: 'done'});
  await session.commit({
    type: 'tool.started',
    ...model,
    toolCallId: 'call',
    toolName: 'write_file',
  });
  return session;
}

let warnSpy: jest.SpyInstance;

beforeEach(async () => {
  files.clear();
  jest.clearAllMocks();
  warnSpy = jest.spyOn(console, 'warn').mockImplementation();
  await store().hydrate();
});

afterEach(() => {
  warnSpy.mockRestore();
});

it('reuses a blank launch conversation and restores its manually chosen title', async () => {
  const conversation = await ensureLaunchConversation();
  expect(conversation).toBeDefined();
  expect(await ensureLaunchConversation()).toBe(conversation);
  if (!conversation) throw new Error('Missing conversation');
  await store().renameConversation(conversation.id, '私有标题');
  await store().hydrate();
  expect(store().conversations[0]).toMatchObject({
    id: conversation.id,
    title: '私有标题',
    titleSource: 'user',
  });
});

it('does not reuse a blocked blank conversation on launch', async () => {
  const blocked = await store().createConversation();
  const name = `${blocked.id}.1.jsonl`;
  files.set(name, `${files.get(name) ?? ''}invalid\n`);
  await store().hydrate();
  expect(store().conversations).toHaveLength(1);

  const launch = await ensureLaunchConversation();

  expect(launch?.id).not.toBe(blocked.id);
  expect(store().conversations).toHaveLength(2);
});

it('rebuilds the same messages, thinking time and signed model history from JSONL', async () => {
  const {id, commit} = await start();
  await commit({
    type: 'model.delta_batch',
    ...model,
    chunks: [
      {at: 101, chunk: {choices: [{delta: {reasoning_content: 'think'}}]}},
      {
        at: 102,
        chunk: {
          choices: [
            {
              delta: {
                content: 'answer',
                title: '标题',
                server_tool_calls: [
                  {
                    index: 0,
                    reasoning_content: 'signed reasoning',
                    calls: [
                      {
                        id: 'server-call',
                        index: 0,
                        type: 'server',
                        kind: 'search',
                        action: {type: 'search', query: 'query'},
                        signature: 'signed',
                      },
                    ],
                  },
                ],
              },
              finish_reason: 'stop',
            },
          ],
        },
      },
    ],
  });
  await commit({type: 'model.ended', ...model, outcome: 'done'});
  await commit({type: 'run.ended', runId: model.runId, outcome: 'complete'});
  const expected = store().conversations[0];
  const expectedHistory = buildApiMessages(expected);
  expect(expected.messages[1]).toMatchObject({
    segments: [
      expect.objectContaining({startedAt: 101, endedAt: 102}),
      expect.anything(),
      expect.anything(),
    ],
  });
  expect(JSON.stringify(expectedHistory)).toContain('"signature":"signed"');
  useChatStore.setState({conversations: []});
  await store().hydrate();
  expect(store().conversations).toEqual([expected]);
  expect(buildApiMessages(store().conversations[0])).toEqual(expectedHistory);
  expect((await readConversationFacts(id)).issues).toEqual([]);
});

it('recovers a torn tool tail exactly once and quotes no private payload in diagnostics', async () => {
  const {id} = await startTool();
  const name = [...files.keys()][0];
  files.set(name, files.get(name) + '{"half":');
  await store().hydrate();
  const restored = store().conversations[0];
  expect(restored.messages.at(-1)).toMatchObject({
    status: 'aborted',
    clientToolCalls: [
      {id: 'call', status: 'failed', error: '工具调用已中断，执行结果未知。'},
    ],
  });
  const exported = await buildConversationDiagnostics(id);
  expect(exported).toContain('"outcome":"unknown"');
  expect(exported).toContain('"outcome":"interrupted"');
  expect(exported).toContain('"reason":"uncommitted"');
  expect(exported).not.toContain(secret);
  const written = logStorage.append.mock.calls.length;
  await store().hydrate();
  expect(store().conversations[0]).toEqual(restored);
  expect(logStorage.append).toHaveBeenCalledTimes(written);
});

it('stops at an invalid committed record, without manufacturing a recovery outcome', async () => {
  const {id} = await start();
  const name = [...files.keys()][0];
  files.set(name, files.get(name) + 'invalid\n');
  const written = logStorage.append.mock.calls.length;
  await store().hydrate();
  expect(store().storageError).toContain('损坏');
  // 日志损坏时无法补记终态，但内存投影仍要收尾，不能永久停在 streaming。
  expect(store().conversations[0].messages.at(-1)?.status).toBe('aborted');
  expect((await readConversationFacts(id)).issues).toEqual([
    {
      reason: 'invalid',
      position: 4,
      segment: `${id}.1.jsonl`,
      line: 4,
    },
  ]);
  await expect(store().renameConversation(id, '新标题')).rejects.toThrow(
    '暂不可写',
  );
  expect(logStorage.append).toHaveBeenCalledTimes(written);
});

it('publishes only committed records and stops appending after a storage failure', async () => {
  const {id, commit} = await start();
  logStorage.append.mockRejectedValueOnce(new Error('disk full'));
  await expect(
    commit({
      type: 'model.delta_batch',
      ...model,
      chunks: [{at: 20, chunk: {choices: [{delta: {content: 'lost'}}]}}],
    }),
  ).rejects.toThrow('写入失败');
  expect(store().conversations[0].messages.at(-1)?.content).toBe('');
  await expect(
    commit({type: 'model.ended', ...model, outcome: 'done'}),
  ).rejects.toThrow('暂不可写');
  const facts = await readConversationFacts(id);
  expect(facts.events.map(event => event.payload.type)).toEqual([
    'conversation.created',
    'run.started',
    'model.started',
  ]);
  await store().hydrate();
  expect(store().conversations[0].messages.at(-1)?.status).toBe('aborted');
});

it.each([true, false])(
  'can clear or delete a blocked conversation without reviving old history (delete: %s)',
  async deleted => {
    const {id} = await start();
    const name = [...files.keys()][0];
    files.set(name, files.get(name) + 'invalid\n');
    await store().hydrate();
    expect(store().storageError).toContain('损坏');

    await expect(
      removeConversationHistory(id, deleted),
    ).resolves.toBeUndefined();
    expect(files.size).toBe(deleted ? 0 : 1);
    expect(store().conversations).toHaveLength(deleted ? 0 : 1);
    expect(
      store().conversations.map(conversation => ({
        id: conversation.id,
        messages: conversation.messages,
      })),
    ).toEqual(deleted ? [] : [{id, messages: []}]);
  },
);

it('reopens a cleared conversation when the old log occupied the next segment', async () => {
  const {id} = await store().createConversation();
  files.set(`${id}.2.jsonl`, 'invalid\n');
  files.set(`${id}.4.jsonl`, 'old data\n');
  await store().hydrate();
  expect(store().storageError).toContain('损坏');

  await removeConversationHistory(id, false);
  await store().renameConversation(id, '清空后的标题');
  await store().hydrate();

  expect([...files.keys()]).toEqual([`${id}.5.jsonl`]);
  expect(store().storageError).toBeUndefined();
  expect(store().conversations).toEqual([
    expect.objectContaining({id, title: '清空后的标题', messages: []}),
  ]);
});

it('keeps the deletion marker until all segments are removed, including after a gap', async () => {
  const {id} = await store().createConversation();
  const laterSegment = `${id}.3.jsonl`;
  files.set(laterSegment, 'old data\n');
  await store().hydrate();
  const remove = logStorage.remove.getMockImplementation();
  if (!remove) throw new Error('Missing log storage mock');
  logStorage.remove
    .mockImplementationOnce(remove)
    .mockRejectedValueOnce(new Error('cleanup interrupted'));

  await removeConversationHistory(id, true);
  expect(store().conversations).toEqual([]);
  expect([...files.keys()]).toEqual([laterSegment, `${id}.4.jsonl`]);

  await store().hydrate();
  expect(store().conversations).toEqual([]);
  expect([...files.keys()]).toEqual([]);
});

it('exposes an unreadable log as a deletable empty conversation', async () => {
  const id = 'conv_orphan_gap';
  files.set(`${id}.5.jsonl`, 'invalid\n');

  await store().hydrate();

  expect(store().conversations).toEqual([
    expect.objectContaining({
      id,
      title: '无法读取的对话',
      messages: [],
    }),
  ]);
  expect(store().storageError).toContain('无法读取');

  await removeConversationHistory(id, true);
  expect(files.size).toBe(0);
  expect(store().conversations).toEqual([]);
});

it('removes every log segment on clear-all, including undeclared ids', async () => {
  const {id} = await start();
  files.set(
    'conv_orphan.1.jsonl',
    `${JSON.stringify({
      schemaVersion: 1,
      conversationId: 'conv_orphan',
      position: 1,
      occurredAt: 1,
      payload: {
        type: 'conversation.created',
        title: '孤儿',
        titleSource: 'fallback',
        createdAt: 1,
      },
    })}\n`,
  );

  await removeAllConversationData();

  expect(files.size).toBe(0);
  expect(store().conversations).toEqual([]);
  expect(await readConversationFacts(id)).toMatchObject({
    events: [],
  });
});

it('discards logs written by an unsupported schema version', async () => {
  const {id} = await start();
  const name = [...files.keys()][0];
  files.set(
    name,
    JSON.stringify({
      schemaVersion: 999,
      conversationId: id,
      position: 1,
      occurredAt: 1,
      payload: {type: 'conversation.deleted'},
    }) + '\n',
  );

  await store().hydrate();

  expect(files.size).toBe(0);
  expect(store().conversations).toEqual([]);
  expect(store().storageError).toContain('旧版本');
});

it.each([true, false])(
  'finishes interrupted cleanup without reviving old history (delete: %s)',
  async deleted => {
    const {id, commit} = await start();
    await commit({type: 'model.ended', ...model, outcome: 'cancelled'});
    await commit({type: 'run.ended', runId: model.runId, outcome: 'aborted'});
    logStorage.remove.mockRejectedValueOnce(new Error('cleanup stopped'));
    // 清理旧分段失败不影响清空/删除结果，下次加载继续清理。
    await expect(
      removeConversationHistory(id, deleted),
    ).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(
      '[chat] conversation log cleanup pending',
      expect.any(Error),
    );
    expect([...files.values()].join('')).toContain(secret);
    await store().hydrate();
    expect([...files.values()].join('')).not.toContain(secret);
    const emptyConversation = expect.objectContaining({id, messages: []});
    expect(store().conversations).toEqual(deleted ? [] : [emptyConversation]);
    expect(files.size).toBe(deleted ? 0 : 1);
  },
);
