import {createId} from '../../adapters/platform/ids';
import {currentPlatform} from '../../adapters/platform/runtimePlatform';
import {
  buildEnvInfo,
  buildLatestReminder,
} from '../../domain/chat/userMetadata';
import {enabledWebToolCapabilities} from '../../domain/chat/capabilities';
import type {UserMessage, Conversation} from '../../domain/chat/types';
import {
  buildChatRequest,
  isFirstTurnOf,
} from '../../adapters/api/requestBuilder';
import {streamChatCompletion} from '../../adapters/api/chatClient';
import {createWebToolsClient} from '../../adapters/api/webTools';
import {MissingApiKeyError} from '../../adapters/api/errors';
import {
  APP_VERSION,
  MAX_INPUT_LENGTH,
  NETWORK_TIMEOUT_MS,
} from '../../config/appConfig';
import {
  commitConversationEvent,
  removeAllConversationData,
  removeConversationHistory,
  useChatStore,
} from './chatStore';
import {useSettingsStore} from '../settings/settingsStore';
import {createClientTools} from '../extensions/clientTools';
import {useSkillsStore} from '../extensions/skillsStore';
import {modelSupportsImages, resolveModel} from '../../domain/settings/models';
import {fallbackTitle} from '../../utils/text';
import {createChatRunController, type ChatRunRequest} from './chatRun';
const chatRun = createChatRunController({
  stream: streamChatCompletion,
  commit: commitConversationEvent,
  createRunId: () => createId('run'),
  getConversations: () => useChatStore.getState().conversations,
  setStreaming: streaming => useChatStore.getState().setStreaming(streaming),
});

let historyChanges = 0;

async function changeHistory(work: () => Promise<void>): Promise<void> {
  historyChanges += 1;
  try {
    await work();
  } finally {
    historyChanges -= 1;
  }
}

function canStartRun(): boolean {
  if (historyChanges) throw new Error('正在清理对话，请稍后再试。');
  return !chatRun.isRunning();
}

function findConversation(conversationId: string): Conversation | undefined {
  return useChatStore
    .getState()
    .conversations.find(conversation => conversation.id === conversationId);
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

async function runCompletion(params: {
  conversationId: string;
  assistantId: string;
  isFirstTurn: boolean;
  operation: ChatRunRequest['operation'];
  requestConversation: Conversation;
  initialTitle?: string;
}): Promise<void> {
  const {conversationId, assistantId, isFirstTurn} = params;
  const {settings, apiKey} = useSettingsStore.getState();
  const conversation = params.requestConversation;

  const model = resolveModel(settings.model);
  // 每轮开始时重扫 skills/：上一轮或文件页可能已经改过目录，读取失败时沿用上次结果。
  const skills = await useSkillsStore.getState().refresh();
  const clientToolSnapshot = createClientTools(
    skills,
    modelSupportsImages(model),
    {
      enabledWebTools: new Set(
        enabledWebToolCapabilities(settings).map(capability => capability.tool),
      ),
      web: createWebToolsClient({apiKey, baseUrl: settings.baseUrl}),
      // 模型在同一个回合里新建或修改 Skill 后，后续读取要能看到最新目录。
      reloadSkills: () => useSkillsStore.getState().refresh(),
    },
  );
  await chatRun.start({
    conversationId,
    assistantId,
    operation: params.operation,
    initialTitle: params.initialTitle,
    appVersion: APP_VERSION,
    platform: currentPlatform(),
    request: buildChatRequest({
      conversation,
      settings,
      isFirstTurn,
      clientTools: clientToolSnapshot.definitions,
      toolPrompt: clientToolSnapshot.prompt,
    }),
    clientTools: clientToolSnapshot,
    apiKey,
    baseUrl: settings.baseUrl,
    timeoutMs: NETWORK_TIMEOUT_MS,
  });
}

/** 重试失败回复时，只回放它之前的消息，并在原位置更新结果。 */
export async function retryFailedReply(
  conversationId: string,
  messageId: string,
): Promise<void> {
  if (!canStartRun()) {
    return;
  }
  if (!useSettingsStore.getState().apiKey.trim()) {
    throw new MissingApiKeyError();
  }
  const conversation = findConversation(conversationId);
  const index =
    conversation?.messages.findIndex(message => message.id === messageId) ?? -1;
  const previous = conversation?.messages[index];
  if (
    !conversation ||
    previous?.role !== 'assistant' ||
    previous.status !== 'error'
  ) {
    return;
  }
  const requestConversation = {
    ...conversation,
    messages: conversation.messages.slice(0, index),
  };
  if (!requestConversation.messages.some(message => message.role === 'user')) {
    return;
  }

  await runCompletion({
    conversationId,
    assistantId: messageId,
    operation: {kind: 'retry', targetId: messageId},
    isFirstTurn: isFirstTurnOf(requestConversation),
    requestConversation,
  });
}

export async function sendMessage(
  conversationId: string,
  rawText: string,
): Promise<void> {
  if (!canStartRun()) {
    return;
  }
  const text = rawText.trim().slice(0, MAX_INPUT_LENGTH);
  if (!text) {
    return;
  }

  const {settings, apiKey} = useSettingsStore.getState();
  if (!apiKey.trim()) {
    throw new MissingApiKeyError();
  }
  const conversation = findConversation(conversationId);
  if (!conversation) {
    return;
  }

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
      capabilities: describeCapabilities(settings),
    }),
  };
  const initialTitle =
    conversation.messages.length === 0 && conversation.titleSource !== 'user'
      ? fallbackTitle(text)
      : undefined;
  await runCompletion({
    conversationId,
    assistantId: createId('msg'),
    operation: {kind: 'send', user: userMessage},
    isFirstTurn: isFirstTurnOf(conversation),
    initialTitle,
    requestConversation: {
      ...conversation,
      messages: [...conversation.messages, userMessage],
    },
  });
}

/**
 * 从指定回复开始重写。
 *
 * 该回复及其之后的轮次都会被丢弃，这样「重新生成」中间某条回答时，后续
 * 内容不会悬空在原答案之上。
 */
export async function regenerateFrom(
  conversationId: string,
  messageId: string,
): Promise<void> {
  if (!canStartRun()) {
    return;
  }
  const {apiKey} = useSettingsStore.getState();
  if (!apiKey.trim()) {
    throw new MissingApiKeyError();
  }
  const conversation = findConversation(conversationId);
  if (!conversation) {
    return;
  }
  const index = conversation.messages.findIndex(
    message => message.id === messageId,
  );
  if (
    !conversation ||
    index < 0 ||
    conversation.messages[index].role !== 'assistant'
  ) {
    return;
  }
  // 没有可回放的用户消息时（例如首条就是助手消息）无法重写。
  const hasUserMessage = conversation.messages
    .slice(0, index)
    .some(message => message.role === 'user');
  if (!hasUserMessage) {
    return;
  }

  const requestConversation = {
    ...conversation,
    messages: conversation.messages.slice(0, index),
  };
  await runCompletion({
    conversationId,
    assistantId: createId('msg'),
    operation: {kind: 'regenerate', targetId: messageId},
    isFirstTurn: isFirstTurnOf(requestConversation),
    requestConversation,
  });
}

export function flushChatStream(): Promise<void> {
  return chatRun.flushPending();
}

export function stopStreaming(): void {
  chatRun.cancel();
}

/** 清理前先停运行；写入失败导致的 reject 不应阻止清空/删除。 */
async function cancelForCleanup(conversationId: string | null): Promise<void> {
  try {
    await chatRun.cancelConversation(conversationId);
  } catch {
    // 运行已经结束；具体错误会由发送路径展示，清理继续。
  }
}

export function deleteConversation(conversationId: string): Promise<void> {
  return changeHistory(async () => {
    await cancelForCleanup(conversationId);
    await removeConversationHistory(conversationId, true);
  });
}

export function deleteAllConversations(): Promise<void> {
  return changeHistory(async () => {
    await cancelForCleanup(null);
    await removeAllConversationData();
  });
}

export function clearMessages(conversationId: string): Promise<void> {
  return changeHistory(async () => {
    await cancelForCleanup(conversationId);
    await removeConversationHistory(conversationId, false);
  });
}
