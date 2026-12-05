import {
  CONVERSATION_EVENT_VERSION,
  conversationEventSchema,
  type ConversationEventInput,
} from '../../src/domain/chat/conversationEvent';
import {
  applyConversationEvent,
  finalizeInterruptedRun,
  interruptionEvents,
  type ConversationProjection,
} from '../../src/features/chat/conversationProjection';

const id = 'conv_retry';
const at = 100;

function event(position: number, payload: ConversationEventInput) {
  return conversationEventSchema.parse({
    schemaVersion: CONVERSATION_EVENT_VERSION,
    conversationId: id,
    position,
    occurredAt: position,
    payload,
  });
}

function seedInterruptedRetry() {
  let state: ConversationProjection = {};
  const steps: ConversationEventInput[] = [
    {
      type: 'conversation.created',
      title: 'New',
      titleSource: 'fallback',
      createdAt: 1,
    },
    {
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
    },
    {type: 'model.started', runId: 'run1', round: 0},
    {
      type: 'model.delta_batch',
      runId: 'run1',
      round: 0,
      chunks: [{at: 4, chunk: {choices: [{delta: {content: 'old answer'}}]}}],
    },
    {type: 'model.ended', runId: 'run1', round: 0, outcome: 'done'},
    {type: 'run.ended', runId: 'run1', outcome: 'error', error: 'fail'},
    {
      type: 'run.started',
      runId: 'run2',
      assistantId: 'a1',
      operation: {kind: 'retry', targetId: 'a1'},
      model: 'model',
      appVersion: 'test',
      platform: 'android',
    },
    {type: 'model.started', runId: 'run2', round: 0},
  ];
  for (const [index, payload] of steps.entries()) {
    state = applyConversationEvent(state, event(index + 1, payload));
  }
  return state;
}

it('finalizes an interrupted retry with the same previous answer as recovery', () => {
  const interrupted = seedInterruptedRetry();
  expect(interrupted.run).toBeDefined();

  const finalized = finalizeInterruptedRun(interrupted, at);
  expect(finalized.conversation?.messages[1]).toMatchObject({
    status: 'aborted',
    content: 'old answer',
  });

  let recovered = interrupted;
  for (const [index, payload] of interruptionEvents(
    interrupted.run!,
  ).entries()) {
    recovered = applyConversationEvent(recovered, event(9 + index, payload));
  }
  expect(recovered.conversation?.messages[1]).toEqual(
    finalized.conversation?.messages[1],
  );
});
