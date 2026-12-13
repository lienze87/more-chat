import {z} from 'zod';
import {READING} from '../../config/appConfig';
import {
  colors,
  kinds,
  type MarkAction,
  type MarkActor,
} from '../../domain/annotations';
import type {ReadingContext, DocumentSnapshot} from '../../domain/reading';
import type {ClientToolContext} from '../extensions/toolDefinitions';
import {loadContent} from './content';
import {loadDocument} from './library';
import {confirmChange, loadMarks, saveMark} from './annotations';
import type {DocumentAccess} from './download';

const parameters = z.strictObject({
  op: z.enum([
    'contents',
    'highlight',
    'annotate',
    'annotations',
    'update',
    'remove',
    'undo',
  ]),
  revision_id: z.string().optional(),
  ref: z.string().optional(),
  quote: z.string().min(1).optional(),
  text: z.string().max(READING.maxNoteChars).optional(),
  color: colors.optional(),
  kind: kinds.optional(),
  author: z.enum(['user', 'assistant']).optional(),
  id: z.string().optional(),
  version: z.int().positive().optional(),
  group_id: z.string().optional(),
  cursor: z.int().nonnegative().optional(),
});
type Input = z.infer<typeof parameters>;

function actionFor(
  input: Input,
  doc: DocumentSnapshot,
  index?: number,
  reading?: ReadingContext,
): MarkAction {
  const {op, id, version, color, text, quote} = input;
  if (op === 'update' || op === 'remove') {
    if (!id || !version) throw new Error('请提供标注 id 和 version。');
    if (op === 'remove') return {op, id, version};
    if (!color && text === undefined) throw new Error('请指定颜色或批注内容。');
    return {op, id, version, color, text};
  }
  if (op === 'undo') {
    if (!input.group_id) throw new Error('请指定 group_id。');
    return {op, groupId: input.group_id};
  }
  let range = reading?.selection;
  if (index !== undefined) {
    const block = doc.blocks[index];
    if (!block) throw new Error('找不到目标段落。');
    const start = quote ? block.text.indexOf(quote) : 0;
    if (start < 0) throw new Error('选文不存在，请核对原文。');
    if (quote && block.text.indexOf(quote, start + 1) >= 0)
      throw new Error('选文重复，请补充上下文。');
    range = {
      first: index,
      last: index,
      start,
      end: quote ? start + quote.length : block.text.length,
    };
  } else if (quote || !range) throw new Error('请先读取正文并提供 ref。');
  return {
    op: 'create',
    range,
    kind: op === 'annotate' ? 'note' : 'highlight',
    color: color ?? 'yellow',
    text: text?.trim() ?? '',
  };
}

export function readerTool(
  documents: Map<string, DocumentAccess>,
  refs: Map<string, {revision: string; index: number}>,
  actor: MarkActor,
  reading?: ReadingContext,
) {
  let writes = 0;
  return {
    description:
      '在已关联文档上标注。highlight 高亮，annotate 写批注。使用本轮 document 返回的 ref 和该块内唯一的原文 quote，省略 quote 标整块，省略 ref 使用用户选文。annotations 分页查询，可按 author、kind、color、group_id 过滤。update/remove 指定 id 和 version，undo 按 group_id 撤销本对话的 AI 标注。多文档时指定 revision_id。用中文讨论、写批注。用 contents 分页查询已有章节总结。章节总结由用户在文章目录中发起。',
    parameters,
    programmatic: true,
    async execute(
      args: unknown,
      {
        callId,
        signal,
        script,
      }: Pick<ClientToolContext, 'callId' | 'signal' | 'script'>,
    ) {
      const input = parameters.parse(args);
      const target = input.ref ? refs.get(input.ref) : undefined;
      if (input.ref && !target)
        throw new Error('引用无效，请调用 document 读取段落。');
      const revision =
        input.revision_id ??
        target?.revision ??
        reading?.revision ??
        (documents.size === 1 ? documents.keys().next().value : undefined);
      if (
        !revision ||
        !documents.has(revision) ||
        (target && target.revision !== revision)
      )
        throw new Error('请指定已关联的文档版本。');
      if (input.op === 'contents') {
        const {items} = await loadContent(revision);
        const start = input.cursor ?? 0;
        const list = Object.values(items)
          .filter(
            item =>
              !target ||
              (item.range.first <= target.index &&
                item.range.last >= target.index),
          )
          .sort((a, b) => a.range.first - b.range.first);
        const contents = [];
        let chars = 0;
        for (const item of list.slice(
          start,
          start + READING.annotationPageSize,
        )) {
          if (chars + item.text.length > READING.pageChars) break;
          contents.push({kind: item.kind, range: item.range, text: item.text});
          chars += item.text.length;
        }
        const end = start + contents.length;
        return {
          text: JSON.stringify({
            contents,
            next_cursor: end < list.length ? end : null,
          }),
        };
      }
      if (input.op === 'annotations') {
        const items = (await loadMarks(revision)).filter(
          item =>
            (!input.author || item.author === input.author) &&
            (!input.kind || item.kind === input.kind) &&
            (!input.color || item.color === input.color) &&
            (!input.group_id || item.groupId === input.group_id),
        );
        const start = input.cursor ?? 0;
        const end = start + READING.annotationPageSize;
        return {
          text: JSON.stringify({
            revision_id: revision,
            annotations: items.slice(start, end).map(item => ({
              id: item.id,
              version: item.version,
              kind: item.kind,
              author: item.author,
              color: item.color,
              group_id: item.groupId,
              quote: item.quote.slice(0, READING.quoteChars),
              text: item.text,
              range: item.range,
            })),
            next_cursor: end < items.length ? end : null,
          }),
        };
      }
      if (++writes > READING.maxAnnotationWrites)
        throw new Error('已达到本轮标注操作上限。');
      const doc = await loadDocument(revision);
      const action = actionFor(
        input,
        doc,
        target?.index,
        reading?.revision === revision ? reading : undefined,
      );
      let confirmed = false;
      if (action.op === 'update' || action.op === 'remove') {
        const item = (await loadMarks(revision)).find(
          mark => mark.id === action.id,
        );
        if (
          item &&
          (item.author === 'user' ||
            item.editedByUser ||
            item.conversationId !== actor.conversationId)
        ) {
          if (script) throw new Error('修改用户标注须由模型单独请求。');
          confirmed = await confirmChange(item, action, signal);
          if (!confirmed) throw new Error('用户未同意修改标注。');
        }
      }
      const result = await saveMark(
        doc,
        action,
        {...actor, confirmed},
        actor.groupId + ':' + callId,
        signal,
      );
      return {
        text: JSON.stringify({
          ...result,
          revision_id: revision,
          ref: input.ref,
        }),
      };
    },
  };
}
