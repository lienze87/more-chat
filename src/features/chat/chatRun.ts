import type {
  ChatCompletionRequest,
  ChatCompletionChunk,
} from '../../adapters/api/types';
import type {
  StreamChatHandle,
  StreamChatOptions,
  StreamDiagnostics,
} from '../../adapters/api/chatClient';
import {buildApiMessages} from '../../adapters/api/requestBuilder';
import {describeError} from '../../adapters/api/errors';
import {CHAT_LIMITS, CONVERSATION_LOG} from '../../config/appConfig';
import type {
  ConversationEventInput,
  RunOperation,
} from '../../domain/chat/conversationEvent';
import type {AssistantMessage, Conversation} from '../../domain/chat/types';
import type {ClientToolSnapshot} from '../extensions/clientTools';
import {FileToolError} from '../extensions/fileToolError';

export interface StreamingState {
  conversationId: string;
  messageId: string;
}

interface ChatRunDeps {
  stream: (options: StreamChatOptions) => StreamChatHandle;
  commit: (id: string, event: ConversationEventInput) => Promise<unknown>;
  createRunId: () => string;
  getConversations: () => Conversation[];
  setStreaming: (streaming: StreamingState | null) => void;
}

export interface ChatRunRequest {
  conversationId: string;
  assistantId: string;
  operation: RunOperation;
  /** 首次发送时写入的兜底标题，作为独立标题事件提交。 */
  initialTitle?: string;
  appVersion: string;
  platform: Extract<ConversationEventInput, {type: 'run.started'}>['platform'];
  request: ChatCompletionRequest;
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  clientTools: Pick<ClientToolSnapshot, 'has' | 'execute'>;
}

export class RunCommitError extends Error {
  constructor(
    error: unknown,
    readonly inputCommitted: boolean,
  ) {
    super(describeError(error));
  }
}

type Commit = (event: ConversationEventInput) => Promise<void>;
type RunOutcome = Extract<
  ConversationEventInput,
  {type: 'run.ended'}
>['outcome'];

function tokenCount(value: number | undefined): number | undefined {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

type FinishReason =
  | 'stop'
  | 'length'
  | 'tool_calls'
  | 'content_filter'
  | 'other';

function finishReasonOf(
  value: string | null | undefined,
): FinishReason | undefined {
  switch (value) {
    case 'stop':
    case 'length':
    case 'tool_calls':
    case 'content_filter':
      return value;
    default:
      return value ? 'other' : undefined;
  }
}

export function createChatRunController(deps: ChatRunDeps) {
  let flushActiveStream: (() => Promise<void>) | undefined;
  let active:
    | {conversationId: string; controller: AbortController; done: Promise<void>}
    | undefined;

  async function streamRound(
    run: ChatRunRequest,
    request: ChatCompletionRequest,
    runId: string,
    round: number,
    signal: AbortSignal,
    commit: Commit,
  ): Promise<void> {
    const startedAt = performance.now();
    await commit({type: 'model.started', runId, round});
    let finishTransport!: (error?: unknown) => void;
    const transportEnded = new Promise<unknown>(resolve => {
      finishTransport = resolve;
    });
    let pending: {at: number; chunk: ChatCompletionChunk}[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let writing: Promise<void> | undefined;
    let handle: StreamChatHandle | undefined;
    let finished = false;
    let flushRequested = false;
    let firstChunkMs: number | undefined;
    let finishReason: string | null | undefined;
    let usage: ChatCompletionChunk['usage'];
    let diagnostics: StreamDiagnostics | undefined;

    const flush = () => {
      clearTimeout(timer);
      timer = undefined;
      if (pending.length === 0) return Promise.resolve();
      const chunks = pending;
      pending = [];
      return commit({type: 'model.delta_batch', runId, round, chunks});
    };

    const close = (error?: unknown) => {
      if (finished) return;
      finished = true;
      flushActiveStream = undefined;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      finishTransport(error);
    };

    const schedule = () => {
      if (finished || writing || timer !== undefined || !pending.length) return;
      timer = setTimeout(flushNow, CHAT_LIMITS.streamFlushIntervalMs);
    };

    const flushNow = () => {
      if (finished || !pending.length) return;
      if (writing) {
        flushRequested = true;
        return;
      }
      flushRequested = false;
      writing = flush();
      void observeWrite(writing);
    };

    const observeWrite = async (batch: Promise<void>) => {
      try {
        await batch;
      } catch (error) {
        close(error);
        return;
      }
      writing = undefined;
      if (flushRequested) flushNow();
      else schedule();
    };
    // 退到后台时等待当前批次落盘后再提交剩余 chunk。
    const drain = async () => {
      if (writing) await writing;
      await flush();
    };
    flushActiveStream = drain;

    const abort = () => {
      close();
      handle?.abort();
    };
    signal.addEventListener('abort', abort);
    if (signal.aborted) abort();
    else {
      try {
        handle = deps.stream({
          apiKey: run.apiKey,
          baseUrl: run.baseUrl,
          request,
          timeoutMs: run.timeoutMs,
          onChunk: chunk => {
            if (finished) return;
            if (pending.length >= CONVERSATION_LOG.maxPendingChunks) {
              close(new Error('流式输出超过日志写入速度，请重试。'));
              handle?.abort();
              return;
            }
            firstChunkMs ??= performance.now() - startedAt;
            finishReason ??= chunk.choices?.[0]?.finish_reason;
            if (chunk.usage) usage = chunk.usage;
            pending.push({at: Date.now(), chunk});
            schedule();
          },
          onDiagnostics: result => {
            diagnostics = result;
          },
          onDone: () => close(),
          onError: close,
        });
      } catch (error) {
        close(error);
      }
    }

    const error = await transportEnded;
    try {
      await writing;
      await flush();
      const outcome = signal.aborted
        ? 'cancelled'
        : error !== undefined &&
            (!diagnostics ||
              diagnostics.outcome === 'done' ||
              diagnostics.outcome === 'eof')
          ? 'client_error'
          : (diagnostics?.outcome ?? 'eof');
      await commit({
        type: 'model.ended',
        runId,
        round,
        outcome,
        durationMs: performance.now() - startedAt,
        firstChunkMs,
        httpStatus: diagnostics?.httpStatus,
        requestId: diagnostics?.requestId || undefined,
        errorCode: diagnostics?.errorCode || undefined,
        finishReason: finishReasonOf(finishReason),
        invalidEvents: diagnostics?.invalidEvents,
        usage: usage
          ? {
              promptTokens: tokenCount(usage.prompt_tokens),
              completionTokens: tokenCount(usage.completion_tokens),
              totalTokens: tokenCount(usage.total_tokens),
            }
          : undefined,
      });
    } catch (failure) {
      handle?.abort();
      throw failure;
    }
    if (error !== undefined) throw error;
  }

  async function execute(run: ChatRunRequest, signal: AbortSignal) {
    const {conversationId, assistantId, operation} = run;
    const runId = deps.createRunId();
    const startedAt = performance.now();
    let inputCommitted = false;
    const commit: Commit = async event => {
      try {
        await deps.commit(conversationId, event);
      } catch (error) {
        throw new RunCommitError(error, inputCommitted);
      }
    };
    const conversation = () =>
      deps.getConversations().find(item => item.id === conversationId);
    const assistant = () =>
      conversation()?.messages.find(
        (item): item is AssistantMessage =>
          item.id === assistantId && item.role === 'assistant',
      );
    const syncAutoTitle = async () => {
      const current = conversation();
      const title = assistant()?.title?.trim();
      if (
        !current ||
        current.titleSource === 'user' ||
        !title ||
        current.title === title
      ) {
        return;
      }
      await commit({
        type: 'conversation.title.updated',
        title,
        titleSource: 'auto',
      });
    };

    await commit({
      type: 'run.started',
      runId,
      assistantId,
      operation,
      model: run.request.model,
      appVersion: run.appVersion,
      platform: run.platform,
    });
    inputCommitted = true;
    if (run.initialTitle) {
      const current = conversation();
      if (current && current.titleSource !== 'user') {
        await commit({
          type: 'conversation.title.updated',
          title: run.initialTitle,
          titleSource: 'fallback',
        });
      }
    }

    let outcome: RunOutcome = 'aborted';
    let failure: string | undefined;
    const system = run.request.messages[0];
    const imageResults = new Map<string, string>();
    let request = run.request;
    try {
      for (let round = 0; !signal.aborted; round += 1) {
        await streamRound(run, request, runId, round, signal, commit);
        if (signal.aborted) break;
        await syncAutoTitle();
        const message = assistant();
        if (!message) throw new Error('对话已不存在。');
        const calls = message.clientToolCalls;
        if (message.status !== 'awaiting_tool') {
          if (
            message.status === 'streaming' &&
            calls.some(call => call.status === 'running')
          ) {
            throw new Error('工具调用未完整返回，请重试。');
          }
          outcome = message.status === 'refused' ? 'refused' : 'complete';
          break;
        }

        if (
          !calls.length ||
          calls.some(call => !run.clientTools.has(call.name))
        ) {
          throw new Error('模型请求了不可用的客户端工具。');
        }
        if (
          round >= CHAT_LIMITS.maxToolRounds ||
          calls.length > CHAT_LIMITS.maxCallsPerRound
        ) {
          throw new Error('本次回答已达到工具调用上限。');
        }

        for (const call of calls) {
          if (signal.aborted) break;
          const toolStartedAt = performance.now();
          await commit({
            type: 'tool.started',
            runId,
            round,
            toolCallId: call.id,
            toolName: call.name,
          });
          let output: string | undefined;
          let toolError: string | undefined;
          let failureKind: 'file_tool' | 'tool_error' | undefined;
          if (!signal.aborted) {
            try {
              const response = await run.clientTools.execute(call, signal);
              if (response.imageUrl)
                imageResults.set(call.id, response.imageUrl);
              output = response.text;
            } catch (error) {
              const fileError = error instanceof FileToolError;
              failureKind = fileError ? 'file_tool' : 'tool_error';
              toolError =
                error instanceof Error ? error.message : '工具执行失败。';
              if (fileError) output = JSON.stringify(error.toResponse());
            }
          }
          const toolOutcome = signal.aborted
            ? 'unknown'
            : failureKind
              ? 'failed'
              : 'completed';
          await commit({
            type: 'tool.ended',
            runId,
            round,
            toolCallId: call.id,
            outcome: toolOutcome,
            output: toolOutcome === 'unknown' ? undefined : output,
            error: toolOutcome === 'failed' ? toolError : undefined,
            failureKind: toolOutcome === 'failed' ? failureKind : undefined,
            durationMs: performance.now() - toolStartedAt,
          });
        }
        if (signal.aborted) break;
        const current = conversation();
        if (!current) throw new Error('对话已不存在。');
        const assistantIndex = current.messages.findIndex(
          item => item.id === assistantId,
        );
        const history = {
          ...current,
          messages: current.messages.slice(0, assistantIndex + 1),
        };
        request = {
          ...run.request,
          messages: buildApiMessages(
            history,
            system?.role === 'system' ? system.content : undefined,
            imageResults,
          ),
          title: undefined,
        };
      }
    } catch (error) {
      if (error instanceof RunCommitError) throw error;
      const status = assistant()?.status;
      outcome = signal.aborted
        ? 'aborted'
        : status === 'complete' || status === 'refused'
          ? status
          : 'error';
      failure = outcome === 'error' ? describeError(error) : undefined;
    }
    const status = assistant()?.status;
    if (
      outcome === 'aborted' &&
      (status === 'complete' || status === 'refused')
    )
      outcome = status;
    if (outcome !== 'error') await syncAutoTitle();
    await commit({
      type: 'run.ended',
      runId,
      outcome,
      error: failure,
      durationMs: performance.now() - startedAt,
    });
  }

  return {
    start(run: ChatRunRequest): Promise<void> {
      if (active) return Promise.resolve();
      const controller = new AbortController();
      const done = execute(run, controller.signal).finally(() => {
        active = undefined;
        deps.setStreaming(null);
      });
      active = {conversationId: run.conversationId, controller, done};
      deps.setStreaming({
        conversationId: run.conversationId,
        messageId: run.assistantId,
      });
      return done;
    },
    cancel: () => active?.controller.abort(),
    flushPending: () => flushActiveStream?.() ?? Promise.resolve(),
    async cancelConversation(id: string | null) {
      const run = active;
      if (run && (id === null || id === run.conversationId)) {
        run.controller.abort();
        await run.done;
      }
    },
    isRunning: () => active !== undefined,
  };
}
