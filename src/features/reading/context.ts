import {READING} from '../../config/appConfig';
import type {
  DocumentSnapshot,
  ReadingContext,
  ReadingPosition,
  TextRange,
} from '../../domain/reading';
import type {AssistantMessage} from '../../domain/chat/types';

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
  const allowed = new Map<string, {revision: string; index: number}>();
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
        for (const {index, ref} of blocks) {
          if (
            Number.isSafeInteger(index) &&
            index >= 0 &&
            typeof ref === 'string'
          )
            allowed.set(ref, {revision, index});
        }
      } catch {
        continue;
      }
    }
  }
  const references = new Map<string, {revision: string; index: number}>();
  for (const match of message.content.matchAll(/\]\(morechat-ref:([\w]+)\)/g)) {
    const target = allowed.get(match[1]);
    if (target) references.set(match[1], target);
  }
  return references;
}
