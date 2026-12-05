import {create} from 'zustand';
import {
  CONVERSATION_EVENT_VERSION,
  conversationEventSchema,
  type ConversationEventInput,
} from '../../domain/chat/conversationEvent';
import type {Conversation} from '../../domain/chat/types';
import {createId} from '../../adapters/platform/ids';
import {
  conversationLog,
  type LogCursor,
  type LogIssue,
} from '../../adapters/data/conversationLog/repository';
import {
  applyConversationEvent,
  finalizeInterruptedRun,
  interruptionEvents,
  type ConversationProjection,
} from './conversationProjection';
import type {StreamingState} from './chatRun';

export type {StreamingState};

interface ChatState {
  conversations: Conversation[];
  streaming: StreamingState | null;
  hydrated: boolean;
  storageError?: string;
  hydrate: () => Promise<void>;
  createConversation: () => Promise<Conversation>;
  renameConversation: (id: string, title: string) => Promise<void>;
  setStreaming: (streaming: StreamingState | null) => void;
}

interface Session {
  projection: ConversationProjection;
  cursor: LogCursor;
  blocked: boolean;
}

const sessions = new Map<string, Session>();
let writeAccess: Promise<boolean> | undefined;
let queue = Promise.resolve();

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function hasWriteAccess() {
  return (writeAccess ??= conversationLog.claimWriter());
}

export function isConversationBlocked(id: string): boolean {
  return sessions.get(id)?.blocked === true;
}

async function requireWriter() {
  if (!(await hasWriteAccess())) {
    throw new Error(
      '当前页面只能读取对话。请关闭其他 MoreChat 标签页后刷新，并确认浏览器支持 Web Locks。',
    );
  }
}

async function readFacts(id: string) {
  const log = await conversationLog.read(id);
  let projection: ConversationProjection = {};
  let count = 0;
  const issues: LogIssue[] = log.issues.slice();
  for (const event of log.events) {
    try {
      projection = applyConversationEvent(projection, event);
      count += 1;
    } catch {
      issues.push({position: event.position, reason: 'lifecycle'});
      break;
    }
  }
  return {...log, events: log.events.slice(0, count), issues, projection};
}

export function readConversationFacts(id: string) {
  return enqueue(() => readFacts(id));
}

function publish(id: string, projection: ConversationProjection) {
  const {conversation} = projection;
  useChatStore.setState(state => {
    const index = state.conversations.findIndex(item => item.id === id);
    const conversations = state.conversations.slice();
    if (index < 0) {
      if (conversation) conversations.unshift(conversation);
    } else if (conversation) {
      conversations[index] = conversation;
    } else {
      conversations.splice(index, 1);
    }
    return {conversations};
  });
}

function blockSession(session: Session): void {
  session.blocked = true;
  session.projection = finalizeInterruptedRun(session.projection, Date.now());
}

async function append(
  id: string,
  session: Session,
  payload: ConversationEventInput,
) {
  const reset =
    payload.type === 'conversation.cleared' ||
    payload.type === 'conversation.deleted';
  // 清空/删除会开启新分段，不依赖旧前缀；即使旧日志损坏也允许执行。
  if (session.blocked && !reset)
    throw new Error('此对话的日志暂不可写，请重新启动应用后检查。');
  const checked = conversationEventSchema.safeParse({
    schemaVersion: CONVERSATION_EVENT_VERSION,
    conversationId: id,
    position: session.cursor.position + 1,
    occurredAt: Date.now(),
    payload,
  });
  if (!checked.success) {
    blockSession(session);
    throw new Error('事件内容无法写入对话日志，请重新启动应用后检查。');
  }
  const event = checked.data;
  let projection: ConversationProjection;
  try {
    projection = applyConversationEvent(reset ? {} : session.projection, event);
    session.cursor = await conversationLog.append(event, session.cursor, reset);
  } catch {
    blockSession(session);
    throw new Error('对话日志写入失败，请重新启动应用后检查。');
  }
  session.projection = projection;
  if (reset) session.blocked = false;
  return projection;
}

export function commitConversationEvent(
  id: string,
  payload: ConversationEventInput,
) {
  return enqueue(async () => {
    await requireWriter();
    const session = sessions.get(id);
    if (!session) throw new Error('对话已不存在。');
    const previous = session.projection.conversation;
    if (
      payload.type === 'conversation.title.updated' &&
      payload.titleSource !== 'user' &&
      (previous?.titleSource === 'user' ||
        (payload.titleSource === 'auto' && previous?.title === payload.title))
    ) {
      return session.projection;
    }
    try {
      const projection = await append(id, session, payload);
      if (projection.conversation !== previous) {
        publish(id, projection);
      }
      return projection;
    } catch (error) {
      // 写入失败时 append 已把内存投影收尾；把可展示状态发布出去，
      // 避免界面永久停在“正在生成”。
      if (session.projection.conversation !== previous) {
        publish(id, session.projection);
      }
      throw error;
    }
  });
}

export function removeConversationHistory(
  id: string,
  deleted: boolean,
): Promise<void> {
  return enqueue(async () => {
    await requireWriter();
    const session = sessions.get(id);
    if (!session?.projection.conversation) {
      await conversationLog.remove(id);
      sessions.delete(id);
      publish(id, {});
      return;
    }
    const previous = session.projection.conversation;
    const {createdAt, title, titleSource} = previous;
    let projection: ConversationProjection;
    try {
      projection = await append(
        id,
        session,
        deleted
          ? {type: 'conversation.deleted'}
          : {type: 'conversation.cleared', createdAt, title, titleSource},
      );
    } catch (error) {
      if (session.projection.conversation !== previous) {
        publish(id, session.projection);
      }
      throw error;
    }
    publish(id, projection);
    if (deleted) sessions.delete(id);
    // 会话本身已经清空/删除；旧分段清理失败不影响结果，下次加载会继续。
    await conversationLog
      .prune(id, session.cursor.start, deleted)
      .catch(error => {
        console.warn('[chat] conversation log cleanup pending', error);
      });
  });
}

/** 清空全部会话日志，包括界面上不可见的损坏或旧版本日志。 */
export function removeAllConversationData(): Promise<void> {
  return enqueue(async () => {
    await requireWriter();
    await conversationLog.removeAll();
    sessions.clear();
    useChatStore.setState({conversations: [], streaming: null});
  });
}

export const useChatStore = create<ChatState>()(set => ({
  conversations: [],
  streaming: null,
  hydrated: false,
  setStreaming: streaming => set({streaming}),

  hydrate: () =>
    enqueue(async () => {
      const writable = await hasWriteAccess();
      const ids = await conversationLog.ids();
      const conversations: Conversation[] = [];
      let storageError = writable ? undefined : '当前页面只能读取对话。';
      sessions.clear();
      for (const id of ids) {
        try {
          const facts = await readFacts(id);
          const deleted =
            facts.events.at(0)?.payload.type === 'conversation.deleted';
          if (
            !deleted &&
            facts.issues.some(issue => issue.reason === 'version')
          ) {
            // 版本不匹配的日志无法投影，直接丢弃，避免会话永久 blocked。
            if (writable) {
              await conversationLog.remove(id);
              storageError = '已丢弃不兼容的旧版本对话日志。';
            } else {
              storageError = '存在不兼容的旧版本对话日志，当前页面无法清理。';
            }
            continue;
          }
          // 没有任何可确认事件的日志无法投影成会话。纯未提交尾部可直接清理；
          // 位置断裂或读取失败时保留原始分段，并列出空会话供用户删除，避免误删
          // 可能仍可恢复的后续分段。
          if (!facts.events.length && !facts.projection.conversation) {
            const unreadable = facts.issues.some(
              issue => issue.reason !== 'uncommitted',
            );
            if (!unreadable) {
              if (writable) {
                await conversationLog.remove(id).catch(() => {
                  storageError = '部分无法读取的对话日志尚未清理完成。';
                });
              }
              continue;
            }
            const placeholder: Conversation = {
              id,
              title: '无法读取的对话',
              titleSource: 'fallback',
              createdAt: 0,
              updatedAt: 0,
              messages: [],
            };
            const session: Session = {
              cursor: facts.cursor,
              projection: {conversation: placeholder},
              blocked: true,
            };
            sessions.set(id, session);
            conversations.push(placeholder);
            storageError = writable
              ? '部分对话日志无法读取，已列出可删除的空会话。'
              : '存在无法读取的对话日志，当前页面只能读取。';
            continue;
          }
          const blocked = facts.issues.some(
            issue => issue.reason !== 'uncommitted',
          );
          const session: Session = {
            cursor: facts.cursor,
            projection: facts.projection,
            blocked,
          };
          if (blocked) storageError = '部分对话日志损坏，仅显示已确认的历史。';
          // 删除标记本身足以判定会话已删除；即使后面还有损坏记录也继续清理。
          if (writable && (deleted || !blocked)) {
            if (facts.obsolete.length || deleted) {
              await conversationLog
                .prune(id, facts.events[0].position, deleted)
                .catch(() => {
                  storageError = '部分旧日志尚未清理完成。';
                });
            }
            if (session.projection.run) {
              try {
                for (const event of interruptionEvents(
                  session.projection.run,
                )) {
                  await append(id, session, event);
                }
              } catch {
                storageError = '部分对话中断状态未能保存。';
              }
            }
          }
          // 只读、日志损坏或补记失败时无法持久化中断终态，但内存投影必须收尾，
          // 否则界面会一直显示“正在生成”。
          if (session.projection.run) {
            session.projection = finalizeInterruptedRun(
              session.projection,
              Date.now(),
            );
          }
          if (session.projection.conversation) {
            sessions.set(id, session);
            conversations.push(session.projection.conversation);
          }
        } catch {
          storageError = '部分对话日志无法读取。';
        }
      }
      set({
        conversations: sortConversationsByRecency(conversations),
        hydrated: true,
        streaming: null,
        storageError,
      });
    }),

  createConversation: () =>
    enqueue(async () => {
      await requireWriter();
      const id = createId('conv');
      const session: Session = {
        projection: {},
        cursor: {position: 0, start: 1, bytes: 0},
        blocked: false,
      };
      const {conversation} = await append(id, session, {
        type: 'conversation.created',
        title: '新对话',
        titleSource: 'fallback',
        createdAt: Date.now(),
      });
      if (!conversation) throw new Error('新建对话失败。');
      sessions.set(id, session);
      publish(id, session.projection);
      return conversation;
    }),

  renameConversation: async (id, title) => {
    const normalized = title.trim();
    if (normalized)
      await commitConversationEvent(id, {
        type: 'conversation.title.updated',
        title: normalized,
        titleSource: 'user',
      });
  },
}));

export const sortConversationsByRecency = (
  conversations: Conversation[],
): Conversation[] =>
  conversations.slice().sort((a, b) => b.updatedAt - a.updatedAt);

export const latestConversationId = (): string | undefined =>
  sortConversationsByRecency(useChatStore.getState().conversations)[0]?.id;

export async function ensureLaunchConversation(): Promise<
  Conversation | undefined
> {
  const {conversations, createConversation} = useChatStore.getState();
  const blank = sortConversationsByRecency(conversations).find(
    conversation =>
      !conversation.messages.length && !isConversationBlocked(conversation.id),
  );
  if (blank) return blank;
  if (!(await hasWriteAccess()))
    return sortConversationsByRecency(conversations)[0];
  return createConversation();
}
