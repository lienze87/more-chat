import type {ConversationEventInput} from '../../src/domain/chat/conversationEvent';
import type {createLogStorageMock} from './conversationLogStorage';
import type {StreamChatOptions} from '../../src/adapters/api/chatClient';
import type {
  ChunkDelta,
  ChatCompletionChunk,
} from '../../src/adapters/api/types';
import type {AssistantMessage, Conversation} from '../../src/domain/chat/types';
import {DEFAULT_SETTINGS} from '../../src/domain/settings/types';

jest.mock('../../src/adapters/api/chatClient', () => ({
  streamChatCompletion: jest.fn(),
}));

// 文件工具现在按真实路径读写 skills/ 与 workspace/，测试用同一份内存文件系统。
jest.mock('../../src/adapters/files/fileStorage', () => {
  const files = new Map<string, string>();
  (
    globalThis as typeof globalThis & {morechatTestFiles?: Map<string, string>}
  ).morechatTestFiles = files;
  return {
    fileStorage: {
      keys: async () => [...files.keys()],
      read: async (path: string) => files.get(path),
      write: async (path: string, value: string) => {
        files.set(path, value);
      },
      remove: async (path: string) => {
        files.delete(path);
      },
      rename: async (from: string, to: string, overwrite: boolean) => {
        const value = files.get(from);
        if (value === undefined) throw new Error('文件不存在。');
        if (!overwrite && files.has(to)) throw new Error('文件已存在。');
        files.set(to, value);
        files.delete(from);
      },
      stat: async (path: string) => {
        const value = files.get(path);
        return value === undefined
          ? undefined
          : {size: new TextEncoder().encode(value).length};
      },
    },
  };
});

/** 测试里的应用内文件，键是 workspace/ 或 skills/ 开头的完整路径。 */
export function testFiles(): Map<string, string> {
  return (
    globalThis as typeof globalThis & {morechatTestFiles: Map<string, string>}
  ).morechatTestFiles;
}

jest.mock('../../src/adapters/data/conversationLog/storage', () =>
  jest.requireActual('./conversationLogStorage').createLogStorageMock(),
);

type EngineModule = typeof import('../../src/features/chat/chatEngine');
type StoreModule = typeof import('../../src/features/chat/chatStore');
type SettingsModule =
  typeof import('../../src/features/settings/settingsStore');
type ClientModule = {streamChatCompletion: jest.Mock};
type ErrorsModule = typeof import('../../src/adapters/api/errors');

interface Modules {
  client: ClientModule;
  engine: EngineModule;
  chat: StoreModule;
  settings: SettingsModule;
  errors: ErrorsModule;
  storage: ReturnType<typeof createLogStorageMock>;
  diagnostics: typeof import('../../src/features/chat/exportConversationJournal');
  skills: typeof import('../../src/features/extensions/skillsStore');
}

// Each test uses independent engine, store, and storage instances.
function loadModules(): Modules {
  const modules = {} as Modules;
  jest.isolateModules(() => {
    modules.client = jest.requireMock<ClientModule>(
      '../../src/adapters/api/chatClient',
    );
    modules.engine = jest.requireActual<EngineModule>(
      '../../src/features/chat/chatEngine',
    );
    modules.chat = jest.requireActual<StoreModule>(
      '../../src/features/chat/chatStore',
    );
    modules.settings = jest.requireActual<SettingsModule>(
      '../../src/features/settings/settingsStore',
    );
    modules.errors = jest.requireActual<ErrorsModule>(
      '../../src/adapters/api/errors',
    );
    modules.storage = jest.requireMock(
      '../../src/adapters/data/conversationLog/storage',
    );
    modules.diagnostics = jest.requireActual(
      '../../src/features/chat/exportConversationJournal',
    );
    modules.skills = jest.requireActual(
      '../../src/features/extensions/skillsStore',
    );
  });
  return modules;
}

export const conversation = (
  overrides: Partial<Conversation> = {},
): Conversation => ({
  id: 'c1',
  title: '新对话',
  titleSource: 'fallback',
  createdAt: 1,
  updatedAt: 1,
  messages: [],
  ...overrides,
});

export const chunk = (
  delta: ChunkDelta,
  finish?: string,
): ChatCompletionChunk => ({
  id: 'cmpl',
  choices: [{index: 0, delta, finish_reason: finish ?? null}],
});

export async function setup(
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

export const lastStreamOptions = async (
  client: ClientModule,
): Promise<StreamChatOptions> => {
  await jest.advanceTimersByTimeAsync(0);
  const {calls} = client.streamChatCompletion.mock;
  return calls[calls.length - 1][0] as StreamChatOptions;
};

/** 系统提示词固定在最前，比较对话轮次时把它排除掉。 */
export const turnsOf = (options: StreamChatOptions) =>
  options.request.messages.filter(message => message.role !== 'system');

export const assistantOf = (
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
