import {z} from 'zod';
import {readingSchema} from '../reading';

/**
 * 对话投影及其复用字段的运行时定义。
 *
 * 运行时校验（事件校验）和 TypeScript 类型都从这些 schema 派生；新增字段时
 * 先改这里，事件与 UI 会同时得到约束。
 */

const clientToolCallSchema = z.object({
  id: z.string(),
  index: z.number().optional(),
  name: z.string(),
  argumentsText: z.string(),
  status: z.enum(['running', 'completed', 'failed']),
  result: z.string().optional(),
  error: z.string().optional(),
});
export type ClientToolCall = z.infer<typeof clientToolCallSchema>;

export const citationAnnotationSchema = z.object({
  type: z.literal('url_citation'),
  url_citation: z.object({
    url: z.string(),
    title: z.string().optional(),
    start_index: z.number(),
    end_index: z.number(),
  }),
});
export type CitationAnnotation = z.infer<typeof citationAnnotationSchema>;

const thinkingSegmentSchema = z.object({
  kind: z.literal('thinking'),
  id: z.string(),
  step: z.number(),
  text: z.string(),
  done: z.boolean().optional(),
  startedAt: z.number(),
  endedAt: z.number().optional(),
});

const clientToolSegmentSchema = z.object({
  kind: z.literal('client_tool'),
  id: z.string(),
  call: clientToolCallSchema,
});

const textSegmentSchema = z.object({
  kind: z.literal('text'),
  id: z.string(),
  text: z.string(),
});

const assistantSegmentSchema = z.discriminatedUnion('kind', [
  thinkingSegmentSchema,
  clientToolSegmentSchema,
  textSegmentSchema,
]);
export type AssistantSegment = z.infer<typeof assistantSegmentSchema>;

const messageStatusSchema = z.enum([
  'streaming',
  'awaiting_tool',
  'complete',
  'error',
  'aborted',
  'refused',
]);

export const usageSchema = z.object({
  prompt_tokens: z.number().optional(),
  completion_tokens: z.number().optional(),
  total_tokens: z.number().optional(),
  completion_tokens_details: z
    .object({
      safety_tokens: z.number().optional(),
      reasoning_tokens: z.number().optional(),
    })
    .optional(),
  prompt_tokens_details: z
    .object({cached_tokens: z.number().optional()})
    .optional(),
});
export type Usage = z.infer<typeof usageSchema>;

const baseMessageSchema = z.object({
  id: z.string(),
  createdAt: z.number(),
  content: z.string(),
  status: messageStatusSchema,
  error: z.string().optional(),
});

export const userMessageSchema = baseMessageSchema.extend({
  role: z.literal('user'),
  reminder: z.string(),
  envInfo: z.string(),
  reading: readingSchema.optional(),
});
export type UserMessage = z.infer<typeof userMessageSchema>;

const assistantToolRoundSchema = z.object({
  content: z.string(),
  reasoning: z.string(),
  clientToolCalls: z.array(clientToolCallSchema),
  segmentEnd: z.number(),
});
export type AssistantToolRound = z.infer<typeof assistantToolRoundSchema>;

const assistantMessageSchema = baseMessageSchema.extend({
  role: z.literal('assistant'),
  segments: z.array(assistantSegmentSchema),
  reasoning: z.string(),
  annotations: z.array(citationAnnotationSchema),
  clientToolCalls: z.array(clientToolCallSchema),
  toolRounds: z.array(assistantToolRoundSchema).optional(),
  activeStep: z.number(),
  title: z.string().optional(),
  refusal: z.string().optional(),
  truncated: z.boolean().optional(),
  model: z.string().optional(),
  usage: usageSchema.optional(),
});
export type AssistantMessage = z.infer<typeof assistantMessageSchema>;

const chatMessageSchema = z.discriminatedUnion('role', [
  userMessageSchema,
  assistantMessageSchema,
]);
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const conversationSchema = z.object({
  id: z.string(),
  title: z.string(),
  titleSource: z.enum(['auto', 'user', 'fallback']),
  createdAt: z.number(),
  updatedAt: z.number(),
  messages: z.array(chatMessageSchema),
});
export type Conversation = z.infer<typeof conversationSchema>;
