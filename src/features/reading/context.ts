import {READING} from '../../config/appConfig';
import type {
  DocumentSnapshot,
  ReadingContext,
  ReadingPosition,
  TextRange,
} from '../../domain/reading';
import type {AssistantMessage, Conversation} from '../../domain/chat/types';

export function excerpt(doc: DocumentSnapshot, range: TextRange) {
  const {first, last, start, end} = range;
  return doc.blocks
    .slice(first, last + 1)
    .map((block, index) =>
      block.text.slice(
        index === 0 ? start : 0,
        first + index === last ? end : undefined,
      ),
    )
    .join('\n');
}

export function readingContext(
  doc: DocumentSnapshot,
  position: ReadingPosition,
  selection?: TextRange,
): ReadingContext {
  const {source, title, revision, blocks} = doc;
  const first = selection?.first ?? position.first;
  const contextStart =
    selection &&
    blocks[first].text.length < READING.contextChars / 2 &&
    first > 0 &&
    blocks[first - 1].text.length < READING.contextChars / 2
      ? first - 1
      : first;
  const contextEnd = selection ? selection.last + 2 : position.last + 1;
  const text = selection ? excerpt(doc, selection) : undefined;
  const context = blocks
    .slice(contextStart, contextEnd)
    .map((block, index) => '[b' + (contextStart + index) + '] ' + block.text)
    .join('\n')
    .slice(0, READING.contextChars);
  return {
    source,
    title,
    revision,
    section: blocks[first].section,
    visible: [position.first, position.last],
    selection,
    quote: text?.slice(0, READING.quoteChars),
    truncated: text ? text.length > READING.quoteChars : undefined,
    context,
  };
}

export function answerReferences(
  message: AssistantMessage,
  reading?: ReadingContext,
) {
  const allowed = new Map<
    string,
    {revision: string; index: number; section?: string}
  >();
  if (reading) {
    for (const match of reading.context.matchAll(/^\[b(\d+)\]/gm)) {
      allowed.set('b' + match[1], {
        revision: reading.revision,
        index: Number(match[1]),
      });
    }
  }
  for (const round of [...(message.toolRounds ?? []), message]) {
    for (const call of round.clientToolCalls) {
      if (
        call.name !== 'document' ||
        call.status !== 'completed' ||
        !call.result
      )
        continue;
      try {
        const {revision, blocks} = JSON.parse(call.result);
        if (typeof revision !== 'string' || !Array.isArray(blocks)) continue;
        for (const {index, ref, section} of blocks) {
          if (
            Number.isSafeInteger(index) &&
            index >= 0 &&
            typeof ref === 'string'
          )
            allowed.set(ref, {
              revision,
              index,
              section: typeof section === 'string' ? section : undefined,
            });
        }
      } catch {
        continue;
      }
    }
  }
  const references = new Map<
    string,
    {revision: string; index: number; section?: string}
  >();
  for (const match of message.content.matchAll(/\]\(morechat-ref:([\w]+)\)/g)) {
    const target = allowed.get(match[1]);
    if (target) references.set(match[1], target);
  }
  return references;
}

export function discussionIndex(
  conversations: Conversation[],
  doc?: DocumentSnapshot,
  selection?: TextRange,
) {
  type Entry = {id: string; index: number; text: string; time: number};
  const refs = new Map<number, Entry[]>();
  if (!doc) return refs;
  for (const {messages, id, title} of conversations) {
    let reading: ReadingContext | undefined;
    function link(block: number, index: number) {
      const message = messages[index];
      if (message?.role !== 'user') return;
      const items = refs.get(block) ?? [];
      if (items.some(item => item.id === id && item.index === index)) return;
      const time = message.createdAt;
      items.push({
        id,
        index,
        time,
        text: [title, new Date(time).toLocaleString(), message.content].join(
          ' · ',
        ),
      });
      refs.set(block, items);
    }
    messages.forEach((message, index) => {
      if (message.role === 'user') {
        reading = message.reading;
        if (reading?.revision !== doc.revision) return;
        const range = reading.selection;
        if (!range) {
          if (!selection) link(reading.visible[0], index);
          return;
        }
        if (
          selection &&
          (range.last < selection.first ||
            range.first > selection.last ||
            (range.last === selection.first && range.end <= selection.start) ||
            (range.first === selection.last && range.start >= selection.end))
        )
          return;
        for (
          let i = Math.max(range.first, selection?.first ?? 0);
          i <=
          Math.min(
            range.last,
            selection?.last ?? range.last,
            doc.blocks.length - 1,
          );
          i++
        )
          link(i, index);
      } else {
        for (const target of answerReferences(message, reading).values()) {
          // 同一问题还引用了选文所在块时，以精确的选区为准。
          const range =
            reading?.revision === doc.revision ? reading.selection : undefined;
          if (
            selection &&
            range &&
            target.index >= range.first &&
            target.index <= range.last
          )
            continue;
          if (
            target.revision === doc.revision &&
            (!selection ||
              (target.index >= selection.first &&
                target.index <= selection.last))
          )
            link(target.index, index - 1);
        }
      }
    });
  }
  return refs;
}
