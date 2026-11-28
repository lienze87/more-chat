import AsyncStorage from '@react-native-async-storage/async-storage';
import {buildApiMessages} from '../src/adapters/api/requestBuilder';
import type {ChunkDelta} from '../src/adapters/api/types';
import {conversationRepository} from '../src/adapters/data/repositories/conversationRepository';
import {STORAGE_KEYS} from '../src/config/appConfig';
import type {Conversation, UserMessage} from '../src/domain/chat/types';
import {
  applyStreamChunk,
  createAssistantMessage,
} from '../src/features/chat/streamReducer';

const user = (id: string): UserMessage => ({
  id,
  role: 'user',
  content: '你好',
  createdAt: 1,
  status: 'complete',
  reminder: '2026-11-22,星期日,上海,App,中文',
  envInfo: '<env_info>测试</env_info>',
});

const conversation = (id: string): Conversation => ({
  id,
  title: id,
  titleSource: 'fallback',
  createdAt: 1,
  updatedAt: 1,
  messages: [user(`u-${id}`)],
});

function completeReply(delta: ChunkDelta) {
  return applyStreamChunk(createAssistantMessage('a1', 1), {
    id: 'chunk',
    choices: [{index: 0, delta, finish_reason: 'stop'}],
  });
}

describe('conversationRepository', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('keeps valid records and drops invalid ones independently', async () => {
    await AsyncStorage.setItem(
      STORAGE_KEYS.conversations,
      JSON.stringify([
        conversation('valid'),
        {...conversation('old-shape'), titleSource: 'legacy'},
        conversation('also-valid'),
      ]),
    );

    await expect(conversationRepository.load()).resolves.toEqual([
      conversation('valid'),
      conversation('also-valid'),
    ]);
  });

  it('restores replies when a stream mixes valid and unsupported annotations', async () => {
    const citation = {
      type: 'url_citation',
      url_citation: {
        url: 'https://example.com',
        start_index: 0,
        end_index: 1,
      },
    };
    const reply = completeReply({
      content: '答案',
      annotations: [
        {type: 'other'},
        citation,
        {type: 'url_citation', url_citation: {url: 'https://example.com'}},
        null,
      ],
    });
    const chat = conversation('streamed');
    chat.messages.push(reply);

    await conversationRepository.save([chat]);

    await expect(conversationRepository.load()).resolves.toEqual([chat]);
    expect(reply.annotations).toEqual([citation]);
  });

  it('round-trips the complete server tool payload for replay', async () => {
    const serverToolCalls = [
      {
        index: 0,
        step_extension: true,
        calls: [
          {
            index: 0,
            id: 'read1',
            type: 'deepseek_read_url',
            kind: 'read_link',
            action: {type: 'read_link', url: 'https://example.com'},
            status: 'completed',
            signature: 'signed-content',
            call_extension: 'metadata',
            page: {
              url: 'https://example.com',
              published_at: null,
              page_extension: {value: 1},
            },
          },
        ],
      },
    ];
    const chat = conversation('tools');
    chat.messages.push(completeReply({server_tool_calls: serverToolCalls}));
    const before = buildApiMessages(chat);
    expect(before.at(-1)).toHaveProperty('server_tool_calls', serverToolCalls);

    await conversationRepository.save([chat]);
    const [restored] = await conversationRepository.load();

    expect(buildApiMessages(restored)).toEqual(before);
  });

  it('does not accept old messages missing current fields', async () => {
    await AsyncStorage.setItem(
      STORAGE_KEYS.conversations,
      JSON.stringify([
        {
          ...conversation('missing-tool-arrays'),
          messages: [
            {
              id: 'a1',
              role: 'assistant',
              content: '',
              createdAt: 1,
              status: 'complete',
              segments: [],
              reasoning: '',
              annotations: [],
              activeStep: 0,
            },
          ],
        },
      ]),
    );

    await expect(conversationRepository.load()).resolves.toEqual([]);
  });
});
