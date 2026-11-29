import type {
  ConversationEvent,
  ConversationEventInput,
} from '../../domain/chat/conversationEvent';
import type {AssistantMessage, Conversation} from '../../domain/chat/types';
import {
  applyFinishReason,
  applyStreamChunk,
  continueAfterTools,
  createAssistantMessage,
  markAborted,
  markFailed,
  upsertClientToolCall,
} from './streamReducer';

interface Run {
  id: string;
  assistantIndex: number;
  previous?: AssistantMessage;
  round: number;
  modelOpen: boolean;
  toolId?: string;
}

export interface ConversationProjection {
  conversation?: Conversation;
  run?: Run;
}

function requireFact(value: unknown): asserts value {
  if (!value) throw new Error('对话日志的事件顺序不一致。');
}

/** retry 失败或中断时恢复原回答；持久化恢复和内存收尾共用。 */
function restorePrevious(
  run: Run,
  message: AssistantMessage,
): AssistantMessage {
  if (
    run.previous?.content &&
    (message.status === 'error' || message.status === 'aborted')
  ) {
    return {...run.previous, status: message.status, error: message.error};
  }
  return message;
}

export function applyConversationEvent(
  state: ConversationProjection,
  event: ConversationEvent,
): ConversationProjection {
  const {conversation, run} = state;
  const {conversationId, occurredAt: at, payload} = event;
  switch (payload.type) {
    case 'conversation.created':
    case 'conversation.cleared':
      requireFact(!run && !conversation);
      return {
        conversation: {
          id: conversationId,
          title: payload.title,
          titleSource: payload.titleSource,
          createdAt: payload.createdAt,
          updatedAt: at,
          messages: [],
        },
      };
    case 'conversation.deleted':
      requireFact(!run);
      return {};
    case 'conversation.title.updated':
      requireFact(conversation);
      return {
        ...state,
        conversation: {
          ...conversation,
          updatedAt: at,
          title: payload.title,
          titleSource: payload.titleSource,
        },
      };
    case 'run.started': {
      requireFact(conversation && !run);
      const {operation, assistantId, runId} = payload;
      let messages = conversation.messages.slice();
      let previous: AssistantMessage | undefined;
      let assistantIndex = messages.length;
      if (operation.kind === 'send') {
        requireFact(
          !messages.some(
            message =>
              message.id === operation.user.id || message.id === assistantId,
          ),
        );
        messages.push(operation.user);
        assistantIndex += 1;
      } else {
        assistantIndex = messages.findIndex(
          message => message.id === operation.targetId,
        );
        const target = messages[assistantIndex];
        requireFact(
          target?.role === 'assistant' &&
            messages
              .slice(0, assistantIndex)
              .some(message => message.role === 'user'),
        );
        if (operation.kind === 'retry') {
          requireFact(target.status === 'error' && assistantId === target.id);
          previous = target;
        } else {
          requireFact(!messages.some(message => message.id === assistantId));
          messages = messages.slice(0, assistantIndex);
        }
      }
      messages[assistantIndex] = createAssistantMessage(
        assistantId,
        previous?.createdAt ?? at,
      );
      return {
        conversation: {...conversation, messages, updatedAt: at},
        run: {id: runId, assistantIndex, previous, round: -1, modelOpen: false},
      };
    }
  }

  requireFact(conversation && run && payload.runId === run.id);
  const assistant = conversation.messages[run.assistantIndex];
  requireFact(assistant?.role === 'assistant');
  const update = (
    message: AssistantMessage,
    nextRun: Run | undefined,
  ): ConversationProjection => {
    const messages = conversation.messages.slice();
    messages[run.assistantIndex] = message;
    return {
      conversation: {...conversation, messages, updatedAt: at},
      run: nextRun,
    };
  };

  switch (payload.type) {
    case 'model.started':
      requireFact(
        !run.modelOpen &&
          !run.toolId &&
          payload.round === run.round + 1 &&
          payload.round === (assistant.toolRounds?.length ?? 0) &&
          assistant.status === 'streaming',
      );
      return {...state, run: {...run, round: payload.round, modelOpen: true}};
    case 'model.delta_batch':
      requireFact(run.modelOpen && payload.round === run.round);
      return update(
        payload.chunks.reduce(
          (message, item) => applyStreamChunk(message, item.chunk, item.at),
          assistant,
        ),
        run,
      );
    case 'model.ended':
      requireFact(run.modelOpen && payload.round === run.round);
      return {...state, run: {...run, modelOpen: false}};
    case 'tool.started':
      requireFact(
        !run.modelOpen &&
          !run.toolId &&
          payload.round === run.round &&
          assistant.status === 'awaiting_tool' &&
          assistant.clientToolCalls.some(
            call =>
              call.id === payload.toolCallId &&
              call.name === payload.toolName &&
              call.status === 'running',
          ),
      );
      return {...state, run: {...run, toolId: payload.toolCallId}};
    case 'tool.ended': {
      requireFact(
        run.toolId &&
          run.toolId === payload.toolCallId &&
          payload.round === run.round,
      );
      const call = assistant.clientToolCalls.find(
        item => item.id === payload.toolCallId,
      );
      requireFact(call);
      let message = assistant;
      if (payload.outcome === 'unknown') {
        requireFact(
          payload.output === undefined && payload.error === undefined,
        );
        message = upsertClientToolCall(assistant, {
          ...call,
          status: 'failed',
          error: '工具调用已中断，执行结果未知。',
        });
      } else {
        message = upsertClientToolCall(assistant, {
          ...call,
          status: payload.outcome,
          result: payload.output,
          error: payload.error,
        });
        if (message.clientToolCalls.every(item => item.status !== 'running')) {
          message = continueAfterTools(message);
        }
      }
      return update(message, {...run, toolId: undefined});
    }
    case 'run.ended': {
      requireFact(!run.modelOpen && !run.toolId);
      let message = assistant;
      switch (payload.outcome) {
        case 'complete':
          requireFact(
            assistant.status === 'streaming' || assistant.status === 'complete',
          );
          if (assistant.status === 'streaming')
            message = applyFinishReason(assistant, 'stop', at);
          break;
        case 'refused':
          requireFact(assistant.status === 'refused');
          break;
        case 'error':
          message = markFailed(assistant, payload.error ?? '生成失败。', at);
          break;
        case 'aborted':
          message = markAborted(assistant, at);
          break;
        case 'interrupted':
          message = markAborted(assistant, at, '工具调用已中断。');
          break;
      }
      message = restorePrevious(run, message);
      return update(message, undefined);
    }
  }
}

/**
 * 不写日志、只把未闭合的运行收尾为可展示状态。
 *
 * 用于只读页面、损坏日志或写入失败：这些场景无法补记终态事件，但界面不能
 * 永远停在「正在生成」。正常恢复仍然优先使用 `interruptionEvents` 持久化。
 */
export function finalizeInterruptedRun(
  state: ConversationProjection,
  at: number,
): ConversationProjection {
  const {conversation, run} = state;
  if (!run) return state;
  if (!conversation) return {...state, run: undefined};
  const assistant = conversation.messages[run.assistantIndex];
  if (!assistant || assistant.role !== 'assistant') {
    return {...state, run: undefined};
  }
  let message = assistant;
  if (run.toolId) {
    const call = message.clientToolCalls.find(item => item.id === run.toolId);
    if (call?.status === 'running') {
      message = upsertClientToolCall(message, {
        ...call,
        status: 'failed',
        error: '工具调用已中断，执行结果未知。',
      });
    }
  }
  message = markAborted(message, at, '工具调用已中断。');
  message = restorePrevious(run, message);
  const messages = conversation.messages.slice();
  messages[run.assistantIndex] = message;
  return {
    conversation: {...conversation, messages, updatedAt: at},
    run: undefined,
  };
}

export function interruptionEvents(run: Run): ConversationEventInput[] {
  const events: ConversationEventInput[] = [];
  if (run.toolId) {
    events.push({
      type: 'tool.ended',
      runId: run.id,
      round: run.round,
      toolCallId: run.toolId,
      outcome: 'unknown',
    });
  }
  if (run.modelOpen) {
    events.push({
      type: 'model.ended',
      runId: run.id,
      round: run.round,
      outcome: 'interrupted',
    });
  }
  events.push({type: 'run.ended', runId: run.id, outcome: 'interrupted'});
  return events;
}
