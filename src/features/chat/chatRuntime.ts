import {create} from 'zustand';
import {
  buildChatRequest,
  isFirstTurnOf,
} from '../../adapters/api/requestBuilder';
import {MissingApiKeyError} from '../../adapters/api/errors';
import {createWebToolsClient} from '../../adapters/api/webTools';
import {
  conversationLog,
  type LogCursor,
  type LogIssue,
} from '../../adapters/data/conversationLog/repository';
import {createId} from '../../adapters/platform/ids';
import {currentPlatform} from '../../adapters/platform/runtimePlatform';
import {
  APP_VERSION,
  MAX_INPUT_LENGTH,
  NETWORK_TIMEOUT_MS,
} from '../../config/appConfig';
import {enabledWebToolCapabilities} from '../../domain/chat/capabilities';
import {
  CONVERSATION_EVENT_VERSION,
  conversationEventSchema,
  type ConversationEventInput,
  type RunOperation,
} from '../../domain/chat/conversationEvent';
import type {
  AssistantMessage,
  Conversation,
  UserMessage,
} from '../../domain/chat/types';
import {
  buildEnvInfo,
  buildLatestReminder,
} from '../../domain/chat/userMetadata';
import type {Settings} from '../../domain/settings/types';
import {modelSupportsImages, resolveModel} from '../../domain/settings/models';
import {fallbackTitle} from '../../utils/text';
import {createPageTools, type ReadPage} from '../interaction/pageTools';
import {createClientTools} from '../extensions/clientTools';
import {useSkillsStore} from '../extensions/skillsStore';
import {useSettingsStore} from '../settings/settingsStore';
import {executeChatRun, type RunDeps, type RunRequest} from './chatRun';
import {
  applyConversationEvent,
  finalizeInterruptedRun,
  interruptionEvents,
  type ConversationProjection,
} from './conversationProjection';

export {RunCommitError} from './chatRun';
export type {RunRequest} from './chatRun';

export interface StreamingState {
  conversationId: string;
  messageId: string;
}

interface Session {
  projection: ConversationProjection;
  cursor: LogCursor;
  blocked: boolean;
}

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
  useChatStore.setState(({conversations}) => ({
    conversations: conversation
      ? conversations.some(item => item.id === id)
        ? conversations.map(item => (item.id === id ? conversation : item))
        : [conversation, ...conversations]
      : conversations.filter(item => item.id !== id),
  }));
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
  if (session.blocked && !reset) {
    throw new Error('此对话的日志暂不可写，请重新启动应用后检查。');
  }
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

/** 写入失败时 append 已收尾内存投影；把可展示状态发布出去，避免界面停在“正在生成”。 */
async function appendAndPublish(
  id: string,
  session: Session,
  payload: ConversationEventInput,
) {
  const previous = session.projection.conversation;
  try {
    const projection = await append(id, session, payload);
    if (projection.conversation !== previous) publish(id, projection);
    return projection;
  } catch (error) {
    if (session.projection.conversation !== previous) {
      publish(id, session.projection);
    }
    throw error;
  }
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
    return appendAndPublish(id, session, payload);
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
    const {createdAt, title, titleSource} = session.projection.conversation;
    await appendAndPublish(
      id,
      session,
      deleted
        ? {type: 'conversation.deleted'}
        : {type: 'conversation.cleared', createdAt, title, titleSource},
    );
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

interface Restored {
  session?: Session;
  error?: string;
}

async function restoreSession(
  id: string,
  writable: boolean,
): Promise<Restored> {
  const facts = await readFacts(id);
  const first = facts.events[0];
  const deleted = first?.payload.type === 'conversation.deleted';
  if (!deleted && facts.issues.some(issue => issue.reason === 'version')) {
    // 版本不匹配的日志无法投影，直接丢弃，避免会话永久 blocked。
    if (!writable) {
      return {error: '存在不兼容的旧版本对话日志，当前页面无法清理。'};
    }
    await conversationLog.remove(id);
    return {error: '已丢弃不兼容的旧版本对话日志。'};
  }
  if (!facts.projection.conversation) {
    // 删除标记或纯未提交尾部可以直接清理；其余空日志保留原始分段并列出空会话，
    // 避免误删可能仍可恢复的后续分段。
    const cleanable =
      deleted || facts.issues.every(issue => issue.reason === 'uncommitted');
    if (cleanable) {
      if (!writable) return {};
      try {
        await conversationLog.remove(id);
        return {};
      } catch {
        return {
          error: deleted
            ? '部分旧日志尚未清理完成。'
            : '部分无法读取的对话日志尚未清理完成。',
        };
      }
    }
    const conversation: Conversation = {
      id,
      title: '无法读取的对话',
      titleSource: 'fallback',
      createdAt: 0,
      updatedAt: 0,
      messages: [],
    };
    return {
      session: {
        cursor: facts.cursor,
        projection: {conversation},
        blocked: true,
      },
      error: writable
        ? '部分对话日志无法读取，已列出可删除的空会话。'
        : '存在无法读取的对话日志，当前页面只能读取。',
    };
  }
  // 能投影出会话就一定有已提交事件，这里只做类型收窄。
  if (!first) throw new Error('对话日志的事件顺序不一致。');
  const blocked = !facts.issues.every(issue => issue.reason === 'uncommitted');
  const session: Session = {
    cursor: facts.cursor,
    projection: facts.projection,
    blocked,
  };
  let error = blocked ? '部分对话日志损坏，仅显示已确认的历史。' : undefined;
  // 删除标记本身足以判定会话已删除；即使后面还有损坏记录也继续清理。
  if (writable && (deleted || !blocked)) {
    if (facts.obsolete.length || deleted) {
      await conversationLog.prune(id, first.position, deleted).catch(() => {
        error = '部分旧日志尚未清理完成。';
      });
    }
    if (session.projection.run) {
      try {
        for (const event of interruptionEvents(session.projection.run)) {
          await append(id, session, event);
        }
      } catch {
        error = '部分对话中断状态未能保存。';
      }
    }
  }
  // 只读、日志损坏或补记失败时无法持久化中断终态，但内存投影必须收尾，
  // 否则界面会一直显示“正在生成”。
  if (session.projection.run) {
    session.projection = finalizeInterruptedRun(session.projection, Date.now());
  }
  return {session, error};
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
          const restored = await restoreSession(id, writable);
          if (restored.session) {
            sessions.set(id, restored.session);
            const conversation = restored.session.projection.conversation;
            if (conversation) conversations.push(conversation);
          }
          if (restored.error) storageError = restored.error;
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
    if (normalized) {
      await commitConversationEvent(id, {
        type: 'conversation.title.updated',
        title: normalized,
        titleSource: 'user',
      });
    }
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
  if (!(await hasWriteAccess())) {
    return sortConversationsByRecency(conversations)[0];
  }
  return createConversation();
}

let active:
  | {conversationId: string; controller: AbortController; done: Promise<void>}
  | undefined;
let flushActiveStream: (() => Promise<void>) | undefined;
let historyChanges = 0;

function runDeps(run: RunRequest): RunDeps {
  return {
    commit: event => commitConversationEvent(run.conversationId, event),
    conversation: () => findConversation(run.conversationId),
    assistant: () => findAssistant(run.conversationId, run.assistantId),
    setFlush: flush => (flushActiveStream = flush),
  };
}

export function runChat(run: RunRequest, signal: AbortSignal) {
  return executeChatRun(run, signal, runDeps(run));
}

function startRun(
  run: RunRequest,
  controller = new AbortController(),
): Promise<void> {
  if (active) return Promise.resolve();
  const done = runChat(run, controller.signal).finally(() => {
    active = undefined;
    useChatStore.getState().setStreaming(null);
  });
  active = {conversationId: run.conversationId, controller, done};
  useChatStore.getState().setStreaming({
    conversationId: run.conversationId,
    messageId: run.assistantId,
  });
  return done;
}

function canStartRun(): boolean {
  if (historyChanges) throw new Error('正在清理对话，请稍后再试。');
  return !active;
}

function findConversation(conversationId: string): Conversation | undefined {
  return useChatStore
    .getState()
    .conversations.find(conversation => conversation.id === conversationId);
}

function findAssistant(
  conversationId: string,
  assistantId: string,
): AssistantMessage | undefined {
  return findConversation(conversationId)?.messages.find(
    (message): message is AssistantMessage =>
      message.id === assistantId && message.role === 'assistant',
  );
}

/** 把设置里的工具开关翻译成 env_info 里的能力清单。 */
function describeCapabilities(settings: {
  webSearch: boolean;
  readUrl: boolean;
}): string[] {
  return [
    ...enabledWebToolCapabilities(settings).map(capability => capability.label),
    '本地文件',
    'JavaScript 执行',
  ];
}

async function regularTools(settings: Settings, apiKey: string) {
  // 每轮重扫目录，同一轮写入 Skill 后也要能立即读到更新。
  const skills = await useSkillsStore.getState().refresh();
  return createClientTools(
    skills,
    modelSupportsImages(resolveModel(settings.model)),
    {
      enabledWebTools: new Set(
        enabledWebToolCapabilities(settings).map(capability => capability.tool),
      ),
      web: createWebToolsClient({apiKey, baseUrl: settings.baseUrl}),
      reloadSkills: () => useSkillsStore.getState().refresh(),
    },
  );
}

async function runCompletion(params: {
  page?: {
    controller: AbortController;
    tools: ReturnType<typeof createPageTools>;
  };
  conversationId: string;
  assistantId: string;
  isFirstTurn: boolean;
  operation: RunOperation;
  requestConversation: Conversation;
  initialTitle?: string;
}): Promise<void> {
  const {conversationId, assistantId, isFirstTurn} = params;
  const {settings, apiKey} = useSettingsStore.getState();
  const clientTools =
    params.page?.tools ?? (await regularTools(settings, apiKey));
  await startRun(
    {
      interactive: !!params.page,
      conversationId,
      assistantId,
      operation: params.operation,
      initialTitle: params.initialTitle,
      appVersion: APP_VERSION,
      platform: currentPlatform(),
      request: buildChatRequest({
        conversation: params.requestConversation,
        settings,
        isFirstTurn,
        clientTools: clientTools.definitions,
        toolPrompt: clientTools.prompt,
      }),
      clientTools,
      apiKey,
      baseUrl: settings.baseUrl,
      timeoutMs: NETWORK_TIMEOUT_MS,
    },
    params.page?.controller,
  );
}

async function replayFrom(
  conversationId: string,
  messageId: string,
  kind: 'retry' | 'regenerate',
): Promise<void> {
  if (!canStartRun()) return;
  if (!useSettingsStore.getState().apiKey.trim()) {
    throw new MissingApiKeyError();
  }
  const conversation = findConversation(conversationId);
  if (!conversation) return;
  const index = conversation.messages.findIndex(
    message => message.id === messageId,
  );
  const target = conversation.messages[index];
  if (index < 0 || target?.role !== 'assistant') return;
  if (kind === 'retry' && target.status !== 'error') return;
  // 没有可回放的用户消息时（例如首条就是助手消息）无法重写。
  const requestConversation = {
    ...conversation,
    messages: conversation.messages.slice(0, index),
  };
  if (!requestConversation.messages.some(message => message.role === 'user')) {
    return;
  }
  const previous = requestConversation.messages.at(-1);
  if (previous?.role === 'user' && previous.interactive) {
    throw new Error('请从生成的 HTML 打开「一起操作」，再发送指令。');
  }
  await runCompletion({
    conversationId,
    assistantId: kind === 'retry' ? messageId : createId('msg'),
    operation:
      kind === 'retry'
        ? {kind: 'retry', targetId: messageId}
        : {kind: 'regenerate', targetId: messageId},
    isFirstTurn: isFirstTurnOf(requestConversation),
    requestConversation,
  });
}

/** 重试失败回复时，只回放它之前的消息，并在原位置更新结果。 */
export function retryFailedReply(
  conversationId: string,
  messageId: string,
): Promise<void> {
  return replayFrom(conversationId, messageId, 'retry');
}

/**
 * 从指定回复开始重写。
 *
 * 该回复及其之后的轮次都会被丢弃，这样「重新生成」中间某条回答时，后续
 * 内容不会悬空在原答案之上。
 */
export function regenerateFrom(
  conversationId: string,
  messageId: string,
): Promise<void> {
  return replayFrom(conversationId, messageId, 'regenerate');
}

export async function sendMessage(
  conversationId: string,
  rawText: string,
  interaction?: {
    controller: AbortController;
    read: ReadPage;
    assistantId: string;
  },
): Promise<void> {
  if (interaction && active?.controller.signal.aborted) await active.done;
  if (interaction?.controller.signal.aborted) return;
  if (!canStartRun()) {
    if (interaction) throw new Error('另一个回答仍在生成，请稍后再试。');
    return;
  }
  const text = rawText.trim().slice(0, MAX_INPUT_LENGTH);
  if (!text) return;

  const {settings, apiKey} = useSettingsStore.getState();
  if (!apiKey.trim()) throw new MissingApiKeyError();
  const snapshot =
    interaction &&
    (await interaction.read(undefined, interaction.controller.signal));
  if (interaction?.controller.signal.aborted) return;
  if (interaction && !canStartRun())
    throw new Error('另一个回答仍在生成，请稍后再试。');
  const conversation = findConversation(conversationId);
  if (!conversation) return;

  const now = Date.now();
  const platform = currentPlatform();
  const userMessage: UserMessage = {
    id: createId('msg'),
    role: 'user',
    content: text,
    createdAt: now,
    status: 'complete',
    reminder: buildLatestReminder(new Date(now), {
      language: settings.language,
      location: settings.location,
      platform: platform === 'web' ? 'Web' : 'App',
    }),
    // 环境快照在发送时固化，回放历史时不会变成“当前”的能力。
    envInfo: buildEnvInfo({
      clientVersion: APP_VERSION,
      platform,
      capabilities: snapshot ? ['互动页面'] : describeCapabilities(settings),
    }),
    ...(snapshot && {interactive: true}),
  };
  if (snapshot) {
    const data = JSON.stringify(snapshot).replaceAll('<', '\\u003c');
    userMessage.envInfo +=
      '\n<page_observation>' + data + '</page_observation>';
  }
  const initialTitle =
    conversation.messages.length === 0 && conversation.titleSource !== 'user'
      ? fallbackTitle(text)
      : undefined;
  await runCompletion({
    conversationId,
    assistantId: interaction?.assistantId ?? createId('msg'),
    page:
      interaction && snapshot
        ? {
            controller: interaction.controller,
            tools: createPageTools(snapshot, interaction.read),
          }
        : undefined,
    operation: {kind: 'send', user: userMessage},
    isFirstTurn: isFirstTurnOf(conversation),
    initialTitle,
    requestConversation: {
      ...conversation,
      messages: [...conversation.messages, userMessage],
    },
  });
}

export function flushChatStream(): Promise<void> {
  return flushActiveStream?.() ?? Promise.resolve();
}

export function stopStreaming(): void {
  active?.controller.abort();
}

/** 清理前先停运行；写入失败导致的 reject 不应阻止清空/删除。 */
async function cleanup(
  conversationId: string | null,
  work: () => Promise<void>,
): Promise<void> {
  historyChanges += 1;
  try {
    const run = active;
    if (
      run &&
      (conversationId === null || run.conversationId === conversationId)
    ) {
      run.controller.abort();
      await run.done.catch(() => undefined);
    }
    await work();
  } finally {
    historyChanges -= 1;
  }
}

export const deleteConversation = (conversationId: string) =>
  cleanup(conversationId, () =>
    removeConversationHistory(conversationId, true),
  );

export const deleteAllConversations = () =>
  cleanup(null, removeAllConversationData);

export const clearMessages = (conversationId: string) =>
  cleanup(conversationId, () =>
    removeConversationHistory(conversationId, false),
  );
