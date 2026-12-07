import type {createLogStorageMock} from '../support/conversationLogStorage';

jest.mock('../../src/adapters/data/conversationLog/storage', () =>
  jest
    .requireActual('../support/conversationLogStorage')
    .createLogStorageMock(),
);

const id = 'conv_read_only';

function event(position: number, payload: unknown): string {
  return JSON.stringify({
    schemaVersion: 1,
    conversationId: id,
    position,
    occurredAt: position,
    payload,
  });
}

it('hydrates and finalizes without writing when the page is read-only', async () => {
  let modules!: {
    store: typeof import('../../src/features/chat/chatRuntime');
    storage: ReturnType<typeof createLogStorageMock>;
  };
  jest.isolateModules(() => {
    modules = {
      store: jest.requireActual('../../src/features/chat/chatRuntime'),
      storage: jest.requireMock(
        '../../src/adapters/data/conversationLog/storage',
      ),
    };
  });
  const {store, storage} = modules;
  storage.logStorage.claimWriter.mockResolvedValue(false);
  storage.files.set(
    `${id}.1.jsonl`,
    [
      event(1, {
        type: 'conversation.created',
        title: 'Read only',
        titleSource: 'fallback',
        createdAt: 1,
      }),
      event(2, {
        type: 'run.started',
        runId: 'run1',
        assistantId: 'a1',
        operation: {
          kind: 'send',
          user: {
            id: 'u1',
            role: 'user',
            content: 'question',
            createdAt: 1,
            status: 'complete',
            reminder: 'time',
            envInfo: 'env',
          },
        },
        model: 'model',
        appVersion: 'test',
        platform: 'android',
      }),
      event(3, {type: 'model.started', runId: 'run1', round: 0}),
    ].join('\n') + '\n',
  );

  await store.useChatStore.getState().hydrate();

  expect(store.useChatStore.getState().storageError).toContain('只能读取');
  expect(
    store.useChatStore.getState().conversations[0].messages[1],
  ).toMatchObject({status: 'aborted'});
  expect(storage.logStorage.append).not.toHaveBeenCalled();

  await expect(
    store.useChatStore.getState().renameConversation(id, 'new title'),
  ).rejects.toThrow('只能读取');
  await expect(
    store.useChatStore.getState().createConversation(),
  ).rejects.toThrow('只能读取');
  await expect(store.removeConversationHistory(id, false)).rejects.toThrow(
    '只能读取',
  );
  await expect(store.removeAllConversationData()).rejects.toThrow('只能读取');
});
