import {z} from 'zod';
import type {TextRange} from './reading';

export const colors = z.enum(['yellow', 'green', 'blue', 'red', 'purple']);
export const kinds = z.enum(['highlight', 'note', 'bookmark']);
export type MarkColor = z.infer<typeof colors>;
export type MarkKind = z.infer<typeof kinds>;
export interface Mark {
  id: string;
  version: number;
  kind: MarkKind;
  color: MarkColor;
  text: string;
  range: TextRange;
  quote: string;
  prefix: string;
  suffix: string;
  author: 'user' | 'assistant';
  groupId?: string;
  conversationId?: string;
  editedByUser?: boolean;
  createdAt: number;
  updatedAt: number;
}
export type MarkAction =
  | {
      op: 'create';
      kind: MarkKind;
      range: TextRange;
      color: MarkColor;
      text: string;
    }
  | {
      op: 'update';
      id: string;
      version: number;
      color?: MarkColor;
      text?: string;
    }
  | {op: 'remove'; id: string; version: number}
  | {op: 'undo'; groupId: string};

export interface MarkActor {
  author: Mark['author'];
  groupId?: string;
  conversationId?: string;
  confirmed?: boolean;
}

export interface MarkReceipt {
  op: MarkAction['op'];
  id?: string;
  version?: number;
  removed?: number;
  kept?: number;
  group_id?: string;
}

export interface MarkState {
  items: Mark[];
  operations: Record<string, {input: string; receipt: MarkReceipt}>;
}

export function applyMarkAction(
  state: MarkState,
  action: MarkAction,
  actor: MarkActor,
  now: number,
  create: () => Mark,
): MarkReceipt {
  if (action.op === 'create') {
    const item = create();
    state.items.push(item);
    return {op: 'create', id: item.id, version: 1, group_id: item.groupId};
  }
  if (action.op === 'undo') {
    let removed = 0;
    let kept = 0;
    state.items = state.items.filter(item => {
      if (item.author !== 'assistant' || item.groupId !== action.groupId)
        return true;
      if (
        actor.author === 'assistant' &&
        item.conversationId !== actor.conversationId
      )
        throw new Error('只能撤销本对话的操作组。');
      if (item.editedByUser) {
        kept++;
        return true;
      }
      removed++;
      return false;
    });
    return {op: 'undo', removed, kept, group_id: action.groupId};
  }
  const item = state.items.find(entry => entry.id === action.id);
  if (!item || item.version !== action.version)
    throw new Error('标注已变化，请重新读取。');
  if (
    actor.author === 'assistant' &&
    !actor.confirmed &&
    (item.author === 'user' ||
      item.editedByUser ||
      item.conversationId !== actor.conversationId)
  )
    throw new Error('修改该标注需要用户确认。');
  if (action.op === 'remove') {
    state.items = state.items.filter(entry => entry.id !== item.id);
    return {op: 'remove', id: item.id, removed: 1};
  }
  if (action.color) item.color = action.color;
  if (action.text !== undefined) {
    if (item.kind === 'note' && !action.text.trim())
      throw new Error('批注内容不能为空。');
    item.text = action.text;
  }
  item.version++;
  item.updatedAt = now;
  if (actor.author === 'user') item.editedByUser = true;
  return {op: 'update', id: item.id, version: item.version};
}
