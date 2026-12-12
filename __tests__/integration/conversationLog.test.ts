import {
  CONVERSATION_EVENT_VERSION,
  type ConversationEvent,
} from '../../src/domain/chat/conversationEvent';
import {
  conversationLog,
  type LogCursor,
} from '../../src/adapters/data/conversationLog/repository';
import type {createLogStorageMock} from '../support/conversationLogStorage';

jest.mock('../../src/adapters/data/conversationLog/storage', () =>
  jest
    .requireActual('../support/conversationLogStorage')
    .createLogStorageMock(),
);

const {files, logStorage} = jest.requireMock<
  ReturnType<typeof createLogStorageMock>
>('../../src/adapters/data/conversationLog/storage');

const id = 'conv_log';
const segment = (start: number) => `${id}.${start}.jsonl`;

function event(
  position: number,
  payload: ConversationEvent['payload'],
): ConversationEvent {
  return {
    schemaVersion: CONVERSATION_EVENT_VERSION,
    conversationId: id,
    position,
    occurredAt: position,
    payload,
  };
}

function created(position = 1): ConversationEvent {
  return event(position, {
    type: 'conversation.created',
    title: '新对话',
    titleSource: 'fallback',
    createdAt: 1,
  });
}

function title(position: number, text: string): ConversationEvent {
  return event(position, {
    type: 'conversation.title.updated',
    title: text,
    titleSource: 'user',
  });
}

async function appendAll(
  events: ConversationEvent[],
  cursor: LogCursor = {position: 0, start: 1, bytes: 0},
): Promise<LogCursor> {
  let next = cursor;
  for (const item of events) {
    next = await conversationLog.append(item, next);
  }
  return next;
}

beforeEach(() => {
  files.clear();
});

it('reads events across rotated segments and keeps positions contiguous', async () => {
  const huge = 'x'.repeat(100_000);
  await appendAll([
    created(),
    title(2, huge),
    title(3, huge),
    title(4, '短标题'),
  ]);

  const log = await conversationLog.read(id);

  expect(log.issues).toEqual([]);
  expect(log.obsolete).toEqual([]);
  expect(log.events.map(item => item.position)).toEqual([1, 2, 3, 4]);
  expect([...files.keys()].sort()).toEqual([segment(1), segment(3)]);
  expect(log.cursor).toMatchObject({position: 4, start: 3});
});

it('starts a new root on clear and prunes old segments', async () => {
  await appendAll([created(), title(2, '旧标题')]);
  const before = await conversationLog.read(id);
  const cleared = event(before.cursor.position + 1, {
    type: 'conversation.cleared',
    title: '新对话',
    titleSource: 'fallback',
    createdAt: 1,
  });
  const cursor = await conversationLog.append(cleared, before.cursor, true);
  await conversationLog.prune(id, cursor.start, false);

  const after = await conversationLog.read(id);

  expect(after.events.map(item => item.payload.type)).toEqual([
    'conversation.cleared',
  ]);
  expect(after.obsolete).toEqual([]);
  expect([...files.keys()]).toEqual([segment(cursor.start)]);
});

it('reports a torn tail with segment and line, then continues in a new segment', async () => {
  await appendAll([created()]);
  const name = segment(1);
  files.set(name, `${files.get(name)}{"schemaVersion":1`);

  const torn = await conversationLog.read(id);
  expect(torn.issues).toEqual([
    {reason: 'uncommitted', position: 2, segment: name, line: 2},
  ]);
  expect(torn.cursor.torn).toBe(true);

  const cursor = await conversationLog.append(title(2, '续写'), torn.cursor);
  const read = await conversationLog.read(id);

  expect(cursor.start).toBe(2);
  expect(read.events.map(item => item.position)).toEqual([1, 2]);
  expect(read.issues).toEqual([
    {reason: 'uncommitted', position: 2, segment: name, line: 2},
  ]);
});

it('keeps the trusted prefix at an invalid committed line', async () => {
  await appendAll([created()]);
  const name = segment(1);
  files.set(name, `${files.get(name)}not-json\n`);

  const log = await conversationLog.read(id);

  expect(log.events.map(item => item.position)).toEqual([1]);
  expect(log.issues).toEqual([
    {reason: 'invalid', position: 2, segment: name, line: 2},
  ]);
});

it('reports a missing middle segment as an order gap', async () => {
  const huge = 'x'.repeat(100_000);
  await appendAll([created(), title(2, huge), title(3, huge), title(4, huge)]);
  expect([...files.keys()].sort()).toEqual([
    segment(1),
    segment(3),
    segment(4),
  ]);
  files.delete(segment(3));

  const log = await conversationLog.read(id);

  expect(log.events.map(item => item.position)).toEqual([1, 2]);
  expect(log.issues).toEqual([
    {reason: 'order', position: 3, segment: segment(4), line: 0},
  ]);
});

it('reports unsupported schema versions and can remove the whole conversation', async () => {
  files.set(
    segment(1),
    `${JSON.stringify({
      schemaVersion: 999,
      conversationId: id,
      position: 1,
      occurredAt: 1,
      payload: {type: 'conversation.deleted'},
    })}\n`,
  );

  const log = await conversationLog.read(id);

  expect(log.events).toEqual([]);
  expect(log.issues).toEqual([
    {reason: 'invalid', position: 1, segment: segment(1), line: 1},
  ]);

  await conversationLog.remove(id);
  expect(files.size).toBe(0);
});

it('keeps the trusted prefix when a segment cannot be read', async () => {
  await appendAll([created()]);
  files.set(segment(2), `${JSON.stringify(title(2, '续写'))}\n`);
  logStorage.read.mockRejectedValueOnce(new Error('io error'));

  const log = await conversationLog.read(id);

  expect(log.events.map(item => item.position)).toEqual([1]);
  expect(log.issues).toEqual([
    {reason: 'missing', position: 2, segment: segment(2), line: 0},
  ]);
});

it('removes every conversation segment for clear-all', async () => {
  await appendAll([created()]);
  files.set('conv_other.1.jsonl', `${JSON.stringify(created())}\n`);

  await conversationLog.removeAll();

  expect(files.size).toBe(0);
});
