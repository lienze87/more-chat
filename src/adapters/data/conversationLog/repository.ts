import {strToU8} from 'fflate';
import {CONVERSATION_LOG} from '../../../config/appConfig';
import {
  CONVERSATION_EVENT_VERSION,
  conversationEventSchema,
  conversationIdPattern,
  type ConversationEvent,
} from '../../../domain/chat/conversationEvent';
import {logStorage} from './storage';

const segmentPattern = /^([a-zA-Z0-9_-]+)\.([1-9]\d*)\.jsonl$/;

export interface LogCursor {
  position: number;
  start: number;
  bytes: number;
  torn?: boolean;
}

export interface LogIssue {
  position: number;
  reason:
    | 'uncommitted'
    | 'invalid'
    | 'order'
    | 'missing'
    | 'version'
    | 'lifecycle';
  /** 出问题的分段名；生命周期问题由投影阶段发现，可能没有分段信息。 */
  segment?: string;
  /** 分段内从 1 开始的行号；分段级问题为 0。 */
  line?: number;
}

function segmentName(id: string, position: number) {
  return `${id}.${position}.jsonl`;
}

function segments(names: string[], id: string): number[] {
  return names
    .flatMap(name => {
      const match = segmentPattern.exec(name);
      return match?.[1] === id ? [Number(match[2])] : [];
    })
    .sort((a, b) => a - b);
}

interface DecodedLine {
  event?: ConversationEvent;
  versionMismatch?: boolean;
}

function decode(line: string): DecodedLine {
  try {
    const value: unknown = JSON.parse(line);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {};
    }
    const version = (value as {schemaVersion?: unknown}).schemaVersion;
    if (typeof version === 'number' && version !== CONVERSATION_EVENT_VERSION) {
      return {versionMismatch: true};
    }
    const parsed = conversationEventSchema.safeParse(value);
    return parsed.success ? {event: parsed.data} : {};
  } catch {
    return {};
  }
}

export const conversationLog = {
  claimWriter: () => logStorage.claimWriter(),

  async ids(): Promise<string[]> {
    return [
      ...new Set(
        (await logStorage.names()).flatMap(
          name => segmentPattern.exec(name)?.[1] ?? [],
        ),
      ),
    ];
  },

  async read(id: string) {
    const starts = segments(await logStorage.names(), id);
    const texts = new Map<number, string | undefined>();
    let generation = 0;
    let hasReset = false;
    // A clear or delete begins a new segment and supersedes all older segments.
    for (let index = starts.length - 1; index >= 0; index -= 1) {
      const start = starts[index];
      let text: string | undefined;
      try {
        text = await logStorage.read(segmentName(id, start));
      } catch {
        // 读取异常与文件缺失同样按 missing 处理，保留其余分段的可信前缀。
        text = undefined;
      }
      texts.set(start, text);
      const newline = text?.indexOf('\n') ?? -1;
      if (!text || newline < 0) continue;
      const event = decode(text.slice(0, newline)).event;
      if (
        event?.position === start &&
        event.conversationId === id &&
        (event.payload.type === 'conversation.cleared' ||
          event.payload.type === 'conversation.deleted')
      ) {
        generation = index;
        hasReset = true;
        break;
      }
    }

    const events: ConversationEvent[] = [];
    const issues: LogIssue[] = [];
    const root = starts[generation] ?? 1;
    const cursor: LogCursor = {position: root - 1, start: root, bytes: 0};
    if (root !== 1 && !hasReset) {
      issues.push({
        reason: 'order',
        position: 1,
        segment: segmentName(id, root),
        line: 0,
      });
      return {events, issues, cursor, obsolete: []};
    }
    for (const start of starts.slice(generation)) {
      const name = segmentName(id, start);
      const text = texts.get(start);
      if (text === undefined) {
        issues.push({
          reason: 'missing',
          position: cursor.position + 1,
          segment: name,
          line: 0,
        });
        break;
      }
      if (start !== cursor.position + 1) {
        issues.push({
          reason: 'order',
          position: cursor.position + 1,
          segment: name,
          line: 0,
        });
        break;
      }
      const lines = text.split('\n');
      const tail = lines.pop();
      let invalid = false;
      for (const [index, line] of lines.entries()) {
        const decoded = decode(line);
        const event = decoded.event;
        const expectedPosition = cursor.position + 1;
        const rootEvent =
          event?.payload.type === 'conversation.cleared' ||
          event?.payload.type === 'conversation.deleted';
        if (
          decoded.versionMismatch ||
          !event ||
          event.conversationId !== id ||
          event.position !== expectedPosition ||
          (rootEvent && expectedPosition !== root) ||
          (event.payload.type === 'conversation.created' &&
            expectedPosition !== 1)
        ) {
          issues.push({
            reason: decoded.versionMismatch
              ? 'version'
              : event
                ? 'order'
                : 'invalid',
            position: expectedPosition,
            segment: name,
            line: index + 1,
          });
          invalid = true;
          break;
        }
        events.push(event);
        cursor.position = event.position;
      }
      if (invalid) break;
      if (tail || !lines.length) {
        issues.push({
          reason: 'uncommitted',
          position: cursor.position + 1,
          segment: name,
          line: lines.length + 1,
        });
      }
      cursor.start = start;
      cursor.bytes = strToU8(text).length;
      cursor.torn = Boolean(tail || !lines.length);
    }
    return {events, issues, cursor, obsolete: starts.slice(0, generation)};
  },

  async append(
    event: ConversationEvent,
    cursor: LogCursor,
    newRoot = false,
  ): Promise<LogCursor> {
    const id = event.conversationId;
    if (
      !conversationIdPattern.test(id) ||
      event.position !== cursor.position + 1
    ) {
      throw new Error('日志写入位置无效。');
    }
    // A reset must sort after every existing segment, including damaged ones.
    const position = newRoot
      ? Math.max(
          event.position,
          (segments(await logStorage.names(), id).at(-1) ?? 0) + 1,
        )
      : event.position;
    if (!Number.isSafeInteger(position)) {
      throw new Error('日志写入位置无效。');
    }
    const line = JSON.stringify({...event, position}) + '\n';
    const bytes = strToU8(line).length;
    let start = cursor.start;
    let occupied = cursor.bytes;
    if (
      newRoot ||
      cursor.torn ||
      (occupied && occupied + bytes > CONVERSATION_LOG.segmentBytes)
    ) {
      start = position;
      occupied = 0;
    }
    const name = segmentName(id, start);
    // A torn first record already occupies this segment name. Reuse only its
    // position, removing the uncommitted bytes before appending the replacement.
    if (start === position && cursor.start === start && cursor.torn) {
      await logStorage.remove(name);
    }
    await logStorage.append(name, line);
    return {position, start, bytes: occupied + bytes};
  },

  async prune(id: string, root: number, deleted: boolean): Promise<void> {
    const starts = segments(await logStorage.names(), id);
    for (const start of starts) {
      if (start !== root && (deleted || start < root)) {
        await logStorage.remove(segmentName(id, start));
      }
    }
    if (deleted) await logStorage.remove(segmentName(id, root));
  },

  async remove(id: string): Promise<void> {
    const starts = segments(await logStorage.names(), id);
    for (const start of starts) {
      await logStorage.remove(segmentName(id, start));
    }
  },

  async removeAll(): Promise<void> {
    // 一次清空整个存储，避免逐文件删除只完成一半时留下无根日志。
    await logStorage.clear();
  },
};
