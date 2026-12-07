import {
  CONVERSATION_EVENT_VERSION,
  type ConversationEvent,
  type ConversationEventInput,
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
export interface Run {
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

function guard(value: unknown): asserts value {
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
  const {conversationId: id, occurredAt: at, payload: p} = event;
  switch (p.type) {
    case 'conversation.created':
    case 'conversation.cleared': {
      guard(!run && !conversation);
      const {title, titleSource, createdAt} = p;
      return {
        conversation: {
          id,
          title,
          titleSource,
          createdAt,
          updatedAt: at,
          messages: [],
        },
      };
    }
    case 'conversation.deleted':
      guard(!run);
      return {};
    case 'conversation.title.updated': {
      guard(conversation);
      const {title, titleSource} = p;
      return {
        ...state,
        conversation: {...conversation, updatedAt: at, title, titleSource},
      };
    }
    case 'run.started': {
      guard(conversation);
      guard(!run);
      const {operation: op, assistantId, runId} = p;
      const messages = conversation.messages.slice();
      let previous: AssistantMessage | undefined;
      let index = messages.length;
      if (op.kind === 'send') {
        guard(
          !messages.some(
            message => message.id === op.user.id || message.id === assistantId,
          ),
        );
        messages.push(op.user);
        index += 1;
      } else {
        index = messages.findIndex(message => message.id === op.targetId);
        const target = messages[index];
        guard(target?.role === 'assistant');
        guard(
          messages.slice(0, index).some(message => message.role === 'user'),
        );
        if (op.kind === 'retry') {
          guard(target.status === 'error' && assistantId === target.id);
          previous = target;
        } else {
          guard(!messages.some(message => message.id === assistantId));
          messages.length = index;
        }
      }
      messages[index] = createAssistantMessage(
        assistantId,
        previous?.createdAt ?? at,
      );
      const nextRun: Run = {
        id: runId,
        assistantIndex: index,
        previous,
        round: -1,
        modelOpen: false,
      };
      return {
        conversation: {...conversation, messages, updatedAt: at},
        run: nextRun,
      };
    }
  }

  guard(conversation);
  guard(run && p.runId === run.id);
  const assistant = conversation.messages[run.assistantIndex];
  guard(assistant?.role === 'assistant');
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

  switch (p.type) {
    case 'model.started':
      guard(!run.modelOpen);
      guard(!run.toolId);
      guard(p.round === run.round + 1);
      guard(p.round === (assistant.toolRounds?.length ?? 0));
      guard(assistant.status === 'streaming');
      return {...state, run: {...run, round: p.round, modelOpen: true}};
    case 'model.delta_batch':
      guard(run.modelOpen);
      guard(p.round === run.round);
      return update(
        p.chunks.reduce(
          (message, item) => applyStreamChunk(message, item.chunk, item.at),
          assistant,
        ),
        run,
      );
    case 'model.ended':
      guard(run.modelOpen);
      guard(p.round === run.round);
      return {...state, run: {...run, modelOpen: false}};
    case 'tool.started':
      guard(!run.modelOpen);
      guard(!run.toolId);
      guard(p.round === run.round);
      guard(assistant.status === 'awaiting_tool');
      guard(
        assistant.clientToolCalls.some(
          call =>
            call.id === p.toolCallId &&
            call.name === p.toolName &&
            call.status === 'running',
        ),
      );
      return {...state, run: {...run, toolId: p.toolCallId}};
    case 'tool.ended': {
      guard(run.toolId === p.toolCallId);
      guard(p.round === run.round);
      const call = assistant.clientToolCalls.find(
        item => item.id === p.toolCallId,
      );
      guard(call);
      let message = assistant;
      if (p.outcome === 'unknown') {
        guard(p.output === undefined && p.error === undefined);
        message = upsertClientToolCall(assistant, {
          ...call,
          status: 'failed',
          error: '工具调用已中断，执行结果未知。',
        });
      } else {
        message = upsertClientToolCall(assistant, {
          ...call,
          status: p.outcome,
          result: p.output,
          error: p.error,
        });
        if (message.clientToolCalls.every(item => item.status !== 'running')) {
          message = continueAfterTools(message);
        }
      }
      return update(message, {...run, toolId: undefined});
    }
    case 'run.ended': {
      guard(!run.modelOpen);
      guard(!run.toolId);
      let message = assistant;
      switch (p.outcome) {
        case 'complete':
          guard(
            assistant.status === 'streaming' || assistant.status === 'complete',
          );
          if (assistant.status === 'streaming') {
            message = applyFinishReason(assistant, 'stop', at);
          }
          break;
        case 'refused':
          guard(assistant.status === 'refused');
          break;
        case 'error':
          message = markFailed(assistant, p.error ?? '生成失败。', at);
          break;
        case 'aborted':
          message = markAborted(assistant, at);
          break;
        case 'interrupted':
          message = markAborted(assistant, at, '工具调用已中断。');
          break;
      }
      return update(restorePrevious(run, message), undefined);
    }
  }
}

/**
 * 不写日志、只把未闭合的运行收尾为可展示状态。
 *
 * 用于只读页面、损坏日志或写入失败：这些场景无法补记终态事件，但界面不能
 * 永远停在「正在生成」。这里复用与持久化恢复相同的事件，保证两条路径一致。
 */
export function finalizeInterruptedRun(
  state: ConversationProjection,
  at: number,
): ConversationProjection {
  const {conversation, run} = state;
  if (!run || !conversation) return {...state, run: undefined};
  const assistant = conversation.messages[run.assistantIndex];
  if (assistant?.role !== 'assistant') return {...state, run: undefined};
  return interruptionEvents(run).reduce(
    (next, payload) =>
      applyConversationEvent(next, {
        schemaVersion: CONVERSATION_EVENT_VERSION,
        conversationId: conversation.id,
        position: 1,
        occurredAt: at,
        payload,
      } as ConversationEvent),
    state,
  );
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
