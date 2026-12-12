import {create} from 'zustand';
import {readingStorage} from '../../adapters/data/readingStorage';
import {documentHash} from '../../adapters/data/documentHash';
import {createId} from '../../adapters/platform/ids';
import {READING} from '../../config/appConfig';
import {
  applyMarkAction,
  type Mark,
  type MarkAction,
  type MarkActor,
  type MarkReceipt,
  type MarkState,
} from '../../domain/annotations';
import type {DocumentSnapshot, TextRange} from '../../domain/reading';
import {excerpt} from './context';

export type NoteMode = 'expanded' | 'collapsed' | 'hidden';

export async function loadNoteMode(revision: string): Promise<NoteMode> {
  const value = await readingStorage.get('noteMode:' + revision);
  return value === 'collapsed' || value === 'hidden' ? value : 'expanded';
}

export function saveNoteMode(revision: string, mode: NoteMode) {
  return readingStorage.set('noteMode:' + revision, mode);
}

const key = (revision: string) => 'marks:' + revision;
export const useMarks = create<Record<string, Mark[]>>(() => ({}));
export const noMarks: Mark[] = [];

function decode(value?: string | null): MarkState {
  return value ? JSON.parse(value) : {items: [], operations: {}};
}

function publish(revision: string, state: MarkState) {
  const items = state.items.sort(
    (a, b) => a.range.first - b.range.first || a.range.start - b.range.start,
  );
  useMarks.setState({[revision]: items});
  return items;
}

// SQLite 排他事务与打开文档时的加载按提交顺序发布，避免迟到的读取覆盖新标注。
let pending = Promise.resolve();
function enqueue<T>(task: () => Promise<T>) {
  const next = pending.then(task);
  pending = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function loadMarks(revision: string) {
  return enqueue(async () =>
    publish(revision, decode(await readingStorage.get(key(revision)))),
  );
}

function anchor(doc: DocumentSnapshot, range: TextRange) {
  const {first, last, start, end} = range;
  const left = doc.blocks[first],
    right = doc.blocks[last];
  if (
    !left ||
    !right ||
    first > last ||
    start < 0 ||
    start > left.text.length ||
    end < 0 ||
    end > right.text.length
  )
    throw new Error('选区超出文档范围。');
  const quote = excerpt(doc, range);
  if (!quote.trim()) throw new Error('请先选中原文。');
  return {
    range,
    quote,
    prefix: left.text.slice(Math.max(0, start - READING.anchorContext), start),
    suffix: right.text.slice(end, end + READING.anchorContext),
  };
}

export function saveMark(
  doc: DocumentSnapshot,
  action: MarkAction,
  actor: MarkActor = {author: 'user'},
  operationId = createId('op'),
  signal?: AbortSignal,
) {
  return enqueue(async () => {
    const params = JSON.stringify([
      action,
      actor.author,
      actor.conversationId,
      actor.groupId,
    ]);
    const input = await documentHash(params);
    let receipt: MarkReceipt | undefined;
    let committed: MarkState | undefined;
    await readingStorage.update(key(doc.revision), value => {
      if (signal?.aborted) throw new Error('标注操作已停止。');
      const state = decode(value);
      const operation = 'op:' + operationId;
      const prior = state.operations[operation];
      if (prior) {
        if (prior.input !== input && prior.input !== params)
          throw new Error('操作 ID 已用于其他标注。');
        receipt = prior.receipt;
      } else {
        const now = Date.now();
        receipt = applyMarkAction(state, action, actor, now, () => {
          if (action.op !== 'create') throw new Error('标注操作无效。');
          if (action.kind === 'note' && !action.text.trim())
            throw new Error('批注内容不能为空。');
          return {
            id: createId('mark'),
            version: 1,
            kind: action.kind,
            color: action.color,
            text: action.text,
            ...anchor(doc, action.range),
            author: actor.author,
            conversationId: actor.conversationId,
            groupId: actor.groupId,
            createdAt: now,
            updatedAt: now,
          };
        });
        state.operations[operation] = {input, receipt};
      }
      committed = state;
      return JSON.stringify(state);
    });
    if (!committed || !receipt) throw new Error('无法保存标注。');
    publish(doc.revision, committed);
    return receipt as MarkReceipt;
  });
}

export interface MarkConfirmation {
  item: Mark;
  action: Extract<MarkAction, {op: 'update' | 'remove'}>;
  answer: (allow: boolean) => void;
}
export const useMarkConfirmation = create<{request?: MarkConfirmation}>(
  () => ({}),
);
export function confirmChange(
  item: Mark,
  action: MarkConfirmation['action'],
  signal: AbortSignal,
) {
  return new Promise<boolean>(resolve => {
    if (signal.aborted || useMarkConfirmation.getState().request) {
      resolve(false);
      return;
    }
    const stop = () => answer(false);
    function answer(allow: boolean) {
      if (useMarkConfirmation.getState().request?.answer !== answer) return;
      useMarkConfirmation.setState({request: undefined});
      signal.removeEventListener('abort', stop);
      resolve(allow);
    }
    signal.addEventListener('abort', stop);
    useMarkConfirmation.setState({request: {item, action, answer}});
  });
}
