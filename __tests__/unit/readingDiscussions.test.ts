import {
  discussionIndex,
  readingContext,
} from '../../src/features/reading/context';
import type {Conversation} from '../../src/domain/chat/types';
import type {DocumentSnapshot} from '../../src/domain/reading';

it('跨会话按版本和区间找回讨论，同一段相邻的两个问题互不干扰', () => {
  const doc: DocumentSnapshot = {
    revision: 'r',
    title: 'Doc',
    bytes: 10,
    source: 'workspace/doc.md',
    blocks: [{kind: 'paragraph', text: 'Alpha beta', section: ''}],
  };
  const position = {first: 0, last: 0, fraction: 0};
  const range = {first: 0, last: 0, start: 0, end: 5};
  function conversation(
    id: string,
    start: number,
    revision = 'r',
  ): Conversation {
    return {
      id,
      title: id,
      titleSource: 'user',
      createdAt: 1,
      updatedAt: 1,
      messages: [
        {
          role: 'user',
          id,
          content: id,
          status: 'complete',
          createdAt: 1,
          reminder: '',
          envInfo: '',
          reading: readingContext({...doc, revision}, position, {
            ...range,
            start,
            end: start + 5,
          }),
        },
      ],
    };
  }
  const conversations = [
    conversation('one', 0),
    conversation('two', 5),
    conversation('previous', 0, 'other'),
  ];
  expect(
    discussionIndex(conversations, doc)
      .get(0)
      ?.map(item => item.id),
  ).toEqual(['one', 'two']);
  expect(
    discussionIndex(conversations, doc, range)
      .get(0)
      ?.map(item => item.id),
  ).toEqual(['one']);
});
