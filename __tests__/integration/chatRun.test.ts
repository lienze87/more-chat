import type {StreamChatOptions} from '../../src/adapters/api/chatClient';
import type {ChatCompletionRequest} from '../../src/adapters/api/types';
import {
  CONVERSATION_EVENT_VERSION,
  conversationEventSchema,
  type ConversationEventInput,
} from '../../src/domain/chat/conversationEvent';
import {
  applyConversationEvent,
  type ConversationProjection,
} from '../../src/features/chat/conversationProjection';
import {createChatRunController} from '../../src/features/chat/chatRun';

it('keeps a completed tool result when the user stops after it resolves', async () => {
  let projection: ConversationProjection = {};
  const committed: ConversationEventInput[] = [];
  let position = 0;
  const commit = async (_id: string, payload: ConversationEventInput) => {
    position += 1;
    committed.push(payload);
    projection = applyConversationEvent(
      projection,
      conversationEventSchema.parse({
        schemaVersion: CONVERSATION_EVENT_VERSION,
        conversationId: 'c1',
        position,
        occurredAt: position,
        payload,
      }),
    );
  };

  let stream!: StreamChatOptions;
  let streamStarted!: () => void;
  const streamReady = new Promise<void>(resolve => {
    streamStarted = resolve;
  });
  let toolStarted!: () => void;
  const toolExecuting = new Promise<void>(resolve => {
    toolStarted = resolve;
  });
  let finishTool!: (value: {text: string}) => void;
  const execute = jest.fn(
    () =>
      new Promise<{text: string}>(resolve => {
        finishTool = resolve;
        toolStarted();
      }),
  );

  const controller = createChatRunController({
    stream: options => {
      stream = options;
      streamStarted();
      return {abort: jest.fn()};
    },
    commit,
    createRunId: () => 'run',
    getConversations: () =>
      projection.conversation ? [projection.conversation] : [],
    setStreaming: jest.fn(),
  });

  const request: ChatCompletionRequest = {
    model: 'model',
    messages: [{role: 'system', content: 'system'}],
    stream: true,
  };
  await commit('c1', {
    type: 'conversation.created',
    title: 'New',
    titleSource: 'fallback',
    createdAt: 1,
  });
  const run = controller.start({
    conversationId: 'c1',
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
    appVersion: 'test',
    platform: 'android',
    request,
    apiKey: 'key',
    baseUrl: '',
    timeoutMs: 0,
    clientTools: {has: () => true, execute},
  });

  await streamReady;
  stream.onChunk({
    id: 'cmpl',
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            {
              index: 0,
              id: 'call',
              function: {name: 'write_file', arguments: '{}'},
            },
          ],
        },
        finish_reason: 'tool_calls',
      },
    ],
  });
  stream.onDone();
  await toolExecuting;

  controller.cancel();
  finishTool({text: 'saved'});
  await run;

  expect(execute).toHaveBeenCalledTimes(1);
  expect(committed.find(event => event.type === 'tool.ended')).toMatchObject({
    outcome: 'completed',
    output: 'saved',
  });
  expect(committed.at(-1)).toMatchObject({
    type: 'run.ended',
    outcome: 'aborted',
  });
});
