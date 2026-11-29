import {z} from 'zod';
import {
  serverToolEventSchema,
  serverToolStepSchema,
  usageSchema,
  userMessageSchema,
} from './schema';

const id = z.string().min(1);
const position = z.number().int().positive();
const time = z.number().nonnegative();
const round = z.number().int().nonnegative();
const modelRun = {runId: id, round};

export const conversationIdPattern = /^[a-zA-Z0-9_-]+$/;
export const CONVERSATION_EVENT_VERSION = 1;

const chunk = z.object({
  id: z.string().default(''),
  model: z.string().optional(),
  usage: usageSchema.nullish(),
  choices: z
    .array(
      z.object({
        index: z.number().default(0),
        delta: z
          .object({
            content: z.string().nullish(),
            reasoning_content: z.string().nullish(),
            title: z
              .string()
              .nullish()
              .transform(value => value ?? undefined),
            refusal: z.string().nullish(),
            annotations: z.unknown().optional(),
            server_tool_calls: z.array(serverToolStepSchema).optional(),
            tool_calls: z
              .array(
                z.object({
                  index: z.number(),
                  id: z.string().optional(),
                  function: z
                    .object({
                      name: z.string().optional(),
                      arguments: z.string().optional(),
                    })
                    .optional(),
                }),
              )
              .optional(),
          })
          .nullish()
          .transform(value => value ?? {}),
        finish_reason: z.string().nullish(),
        server_tool_event: serverToolEventSchema.nullish(),
      }),
    )
    .default([]),
});

const conversationMetadata = {
  title: z.string(),
  titleSource: z.enum(['fallback', 'auto', 'user']),
  createdAt: time,
};

const payload = z.discriminatedUnion('type', [
  z.object({type: z.literal('conversation.created'), ...conversationMetadata}),
  z.object({type: z.literal('conversation.cleared'), ...conversationMetadata}),
  z.object({type: z.literal('conversation.deleted')}),
  z.object({
    type: z.literal('conversation.title.updated'),
    title: id,
    titleSource: z.enum(['fallback', 'auto', 'user']),
  }),
  z.object({
    type: z.literal('run.started'),
    runId: id,
    assistantId: id,
    operation: z.discriminatedUnion('kind', [
      z.object({kind: z.literal('send'), user: userMessageSchema}),
      z.object({kind: z.literal('retry'), targetId: id}),
      z.object({kind: z.literal('regenerate'), targetId: id}),
    ]),
    model: id,
    appVersion: id,
    platform: z.enum(['android', 'ios', 'web']),
  }),
  z.object({type: z.literal('model.started'), ...modelRun}),
  z.object({
    type: z.literal('model.delta_batch'),
    ...modelRun,
    chunks: z.array(z.object({at: time, chunk})).min(1),
  }),
  z.object({
    type: z.literal('model.ended'),
    ...modelRun,
    outcome: z.enum([
      'done',
      'eof',
      'cancelled',
      'timeout',
      'network_error',
      'http_error',
      'missing_body',
      'provider_error',
      'client_error',
      'interrupted',
    ]),
    durationMs: time.optional(),
    firstChunkMs: time.optional(),
    httpStatus: round.optional(),
    requestId: id.optional(),
    errorCode: id.optional(),
    finishReason: z
      .enum(['stop', 'length', 'tool_calls', 'content_filter', 'other'])
      .optional(),
    invalidEvents: round.optional(),
    usage: z
      .object({
        promptTokens: round.optional(),
        completionTokens: round.optional(),
        totalTokens: round.optional(),
      })
      .optional(),
  }),
  z.object({
    type: z.literal('tool.started'),
    ...modelRun,
    toolCallId: id,
    toolName: z.string(),
  }),
  z.object({
    type: z.literal('tool.ended'),
    ...modelRun,
    toolCallId: id,
    outcome: z.enum(['completed', 'failed', 'unknown']),
    output: z.string().optional(),
    error: z.string().optional(),
    durationMs: time.optional(),
    failureKind: z.enum(['file_tool', 'tool_error']).optional(),
  }),
  z.object({
    type: z.literal('run.ended'),
    runId: id,
    outcome: z.enum(['complete', 'error', 'aborted', 'refused', 'interrupted']),
    error: z.string().optional(),
    durationMs: time.optional(),
  }),
]);

export const conversationEventSchema = z.object({
  schemaVersion: z.literal(CONVERSATION_EVENT_VERSION),
  conversationId: z.string().regex(conversationIdPattern),
  position,
  occurredAt: time,
  payload,
});

export type ConversationEvent = z.output<typeof conversationEventSchema>;
export type ConversationEventInput = z.input<typeof payload>;
export type RunOperation = Extract<
  ConversationEventInput,
  {type: 'run.started'}
>['operation'];
