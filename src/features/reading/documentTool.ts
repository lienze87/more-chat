import {z} from 'zod';
import {arxivProvider} from '../../adapters/api/arxiv';
import {READING} from '../../config/appConfig';
import type {ReadingContext, DocumentSnapshot} from '../../domain/reading';
import {loadDocument, paper} from './library';

const parameters = z.object({
  op: z.enum(['outline', 'search', 'read', 'context', 'list', 'import']),
  query: z.string().trim().min(1).optional(),
  offset: z
    .int()
    .nonnegative()
    .optional()
    .describe('从第几个块开始，b12 对应 12'),
});

export function queryDocument(
  doc: DocumentSnapshot,
  args: z.infer<typeof parameters>,
  reading: ReadingContext,
) {
  const {op, offset, query} = args;
  const {revision, title, source} = doc;
  const summary = {revision, title, source, count: doc.blocks.length};
  if (op === 'list' || op === 'import') return summary;
  if (op === 'search' && !query) throw new Error('请提供搜索关键词。');
  const around = reading.selection?.first ?? reading.visible[0];
  const start = offset ?? (op === 'context' ? Math.max(0, around - 1) : 0);
  const blocks = [];
  let chars = 0;
  let index = start;
  for (; index < doc.blocks.length; index++) {
    const block = doc.blocks[index];
    if (op === 'outline' && block.kind !== 'heading') continue;
    if (
      op === 'search' &&
      !block.text.toLowerCase().includes(query!.toLowerCase())
    )
      continue;
    if (
      blocks.length >= READING.pageBlocks ||
      chars + block.text.length > READING.pageChars
    )
      break;
    blocks.push({
      index,
      ref: 'b' + index,
      section: block.section,
      text: block.text,
    });
    chars += block.text.length;
  }
  return {
    ...summary,
    blocks,
    next_offset: index < doc.blocks.length ? index : null,
  };
}

export function documentTool(reading: ReadingContext) {
  let snapshot: Promise<DocumentSnapshot> | undefined;
  return {
    description:
      '读取本次提问绑定的文档。import/list 获取已导入文档信息，outline 目录，search 按 query 搜索，context 选文上下文，read 从 offset 起读。可用 next_offset 继续。用 [章节名](morechat-ref:b12) 引用返回的实际块编号。',
    parameters,
    programmatic: true,
    async execute(args: unknown) {
      const input = parameters.parse(args);
      if (input.op === 'import' && arxivProvider.resolve(reading.source)) {
        const doc = await paper(reading.source);
        if (doc.revision !== reading.revision)
          throw new Error('原文版本已更新，请重新打开论文。');
        snapshot = Promise.resolve(doc);
      }
      snapshot ??= loadDocument(reading.revision);
      const result = queryDocument(await snapshot, input, reading);
      return {text: JSON.stringify(result)};
    },
  };
}
