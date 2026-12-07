import type {ChatCompletionRequest} from '../../src/adapters/api/types';
import type {RunRequest} from '../../src/features/chat/chatRuntime';
import {
  assistantOf,
  chunk,
  lastStreamOptions,
  setup,
} from '../support/chatEngine';

describe('chatRuntime tool cancellation', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('keeps a completed tool result when the user stops after it resolves', async () => {
    const {client, chat, engine} = await setup();
    let finishTool!: (value: {text: string}) => void;
    let toolStarted!: () => void;
    const toolExecuting = new Promise<void>(resolve => {
      toolStarted = resolve;
    });
    const execute = jest.fn(
      () =>
        new Promise<{text: string}>(resolve => {
          finishTool = resolve;
          toolStarted();
        }),
    );
    const controller = new AbortController();
    const request: ChatCompletionRequest = {
      model: 'model',
      messages: [{role: 'system', content: 'system'}],
      stream: true,
    };
    const run: RunRequest = {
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
    };

    const pending = engine.runChat(run, controller.signal);
    const stream = await lastStreamOptions(client);
    stream.onChunk(
      chunk(
        {
          tool_calls: [
            {
              index: 0,
              id: 'call',
              function: {name: 'write_file', arguments: '{}'},
            },
          ],
        },
        'tool_calls',
      ),
    );
    stream.onDone();
    await toolExecuting;

    controller.abort();
    finishTool({text: 'saved'});
    await pending;

    const facts = await chat.readConversationFacts('c1');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(
      facts.events.find(event => event.payload.type === 'tool.ended'),
    ).toMatchObject({
      payload: {outcome: 'completed', output: 'saved'},
    });
    expect(facts.events.at(-1)).toMatchObject({
      payload: {type: 'run.ended', outcome: 'aborted'},
    });
    expect(assistantOf(chat).status).toBe('aborted');
  });
});
