import {z} from 'zod';
import type {DocumentAccess} from './download';
import {READING} from '../../config/appConfig';
import type {ReadingContext, DocumentSnapshot} from '../../domain/reading';
import {loadDocument} from './library';

const parameters = z.object({
  op: z.enum(['outline', 'search', 'read', 'context', 'list']),
  document_id: z.string().min(1).optional(),
  revision_id: z.string().min(1).optional(),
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
  reading?: ReadingContext,
) {
  const {op, offset, query} = args;
  const {revision, title, source} = doc;
  const summary = {revision, title, source, count: doc.blocks.length};

  if (op === 'search' && !query) throw new Error('请提供搜索关键词。');
  const around = reading?.selection?.first ?? reading?.visible[0] ?? 0;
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
      ref: (reading ? '' : 'd' + revision.slice(0, 12) + '_') + 'b' + index,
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

export function documentTool(
  documents: Map<string, DocumentAccess>,
  reading?: ReadingContext,
  refs?: Map<string, {revision: string; index: number}>,
) {
  return {
    description:
      'list 列出本对话可读文档。传 document_id 或 revision_id 选文档。outline 目录，search 按 query 搜索，context 选文附近，read 从 offset 起读。用 next_offset 翻页。引用时原样使用 ref。',
    parameters,
    programmatic: true,
    async execute(args: unknown) {
      const input = parameters.parse(args);
      const available = [...documents.values()];
      if (input.op === 'list')
        return {
          text: JSON.stringify({
            documents: available.map(({title, document_id, revision_id}) => ({
              title,
              document_id,
              revision_id,
            })),
          }),
        };
      const revision =
        input.revision_id ??
        (input.document_id ? undefined : reading?.revision);
      const matches = available.filter(
        item =>
          (!revision || revision === item.revision_id) &&
          (!input.document_id || input.document_id === item.document_id),
      );
      if (!matches.length)
        throw new Error('本对话未关联该文档，请先调用 download 或打开原文。');
      if (matches.length > 1)
        throw new Error('请用 list 查看文档并指定 revision_id。');
      const selected = matches[0];
      const doc = await loadDocument(selected.revision_id);
      const result = queryDocument(
        doc,
        input,
        reading?.revision === doc.revision ? reading : undefined,
      );
      for (const block of result.blocks)
        refs?.set(block.ref, {revision: doc.revision, index: block.index});
      return {
        text: JSON.stringify({
          ...result,
          document_id: selected.document_id,
          revision_id: selected.revision_id,
        }),
      };
    },
  };
}
