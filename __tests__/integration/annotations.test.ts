import {createClientTools} from '../../src/features/extensions/clientTools';
import {
  loadMarks,
  saveMark,
  useMarkConfirmation,
} from '../../src/features/reading/annotations';
import {readingContext} from '../../src/features/reading/context';
import type {DocumentSnapshot} from '../../src/domain/reading';
import type {MarkAction} from '../../src/domain/annotations';

jest.mock('../../src/adapters/data/documentHash', () => ({
  documentHash: async (text: string) =>
    require('node:crypto').createHash('sha256').update(text).digest('hex'),
}));
const mockSaved = new Map<string, string>();
jest.mock('../../src/adapters/data/readingStorage', () => ({
  readingStorage: {
    get: async (key: string) => mockSaved.get(key),
    update: async (key: string, change: (previous: string | null) => string) =>
      mockSaved.set(key, change(mockSaved.get(key) ?? null)),
  },
}));
const doc: DocumentSnapshot = {
  revision: 'rev',
  bytes: 16,
  source: 'workspace/a.md',
  title: 'Test',
  blocks: [{kind: 'paragraph', section: 'Intro', text: 'Alpha Beta Alpha'}],
};
const range = {first: 0, start: 0, last: 0, end: 5};
const create: MarkAction = {
  op: 'create',
  kind: 'note',
  range,
  color: 'blue',
  text: 'A',
};
const actor = {author: 'assistant' as const, conversationId: 'c', groupId: 'g'};
beforeEach(() => {
  mockSaved.clear();
  mockSaved.set(
    'version:rev',
    JSON.stringify({
      source: doc.source,
      revision: doc.revision,
      raw: 'Alpha Beta Alpha',
    }),
  );
});
function session() {
  const reading = readingContext(doc, {first: 0, last: 0, fraction: 0}, range);
  const tools = createClientTools([], false, {
    reading,
    assistantId: 'g',
    conversationId: 'c',
  });
  return (
    id: string,
    input: object,
    name = 'reader',
    signal = new AbortController().signal,
  ) => tools.execute({id, name, argumentsText: JSON.stringify(input)}, signal);
}
it('回执重试去重，参数复用与并发编辑冲突，版本隔离', async () => {
  const receipt = await saveMark(doc, create, actor, 'one');
  expect(await saveMark(doc, create, actor, 'one')).toEqual(receipt);
  await expect(
    saveMark(doc, {...create, text: 'different'}, actor, 'one'),
  ).rejects.toThrow('操作 ID');
  const update: MarkAction = {
    op: 'update',
    id: receipt.id!,
    version: 1,
    text: 'changed',
  };
  const results = await Promise.allSettled([
    saveMark(doc, update),
    saveMark(doc, update),
  ]);
  expect(results.map(item => item.status)).toEqual(['fulfilled', 'rejected']);
  expect(await loadMarks('rev')).toHaveLength(1);
  expect(await loadMarks('other')).toHaveLength(0);
});
it('脚本批量标注和取消后，可撤销已提交部分且保留用户修改', async () => {
  const run = session();
  await run(
    'script',
    {
      code: 'for(const quote of ["Alpha Beta","Beta"]){await tools.call("reader",{op:"highlight",ref:"b0",quote})} return true;',
    },
    'code_exec',
  );
  const items = await loadMarks('rev');
  expect(items).toHaveLength(2);
  await saveMark(doc, {
    op: 'update',
    id: items[0].id,
    version: 1,
    text: '保留',
  });
  const controller = new AbortController();
  controller.abort();
  await expect(
    saveMark(doc, create, actor, 'cancelled', controller.signal),
  ).rejects.toThrow('停止');
  expect(
    JSON.parse((await run('undo', {op: 'undo', group_id: 'g'})).text),
  ).toMatchObject({removed: 1, kept: 1});
  expect((await loadMarks('rev')).map(item => item.text)).toEqual(['保留']);
});
it('校验原文引用并保护人工标注', async () => {
  const run = session();
  await expect(run('bad', {op: 'bookmark', ref: 'b8'})).rejects.toThrow(
    '引用无效',
  );
  await expect(
    run('repeat', {op: 'highlight', ref: 'b0', quote: 'Alpha'}),
  ).rejects.toThrow('重复');
  const user = await saveMark(doc, create);
  const unsub = useMarkConfirmation.subscribe(state =>
    state.request?.answer(false),
  );
  try {
    await expect(
      run('delete', {op: 'remove', id: user.id, version: 1}),
    ).rejects.toThrow('未同意');
  } finally {
    unsub();
  }
  const result = await run('query', {
    op: 'annotations',
    author: 'user',
    color: 'blue',
  });
  expect(JSON.parse(result.text).annotations).toHaveLength(1);
});
