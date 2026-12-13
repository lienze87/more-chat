import {z} from 'zod';
import {
  analysisKind,
  rangeSchema,
  type DocumentSnapshot,
  type TextRange,
} from './reading';

export const analysisScope = z.enum([
  'selection',
  'block',
  'section',
  'document',
]);
export const planSchema = z.object({
  kind: analysisKind,
  scope: analysisScope,
  index: z.int().nonnegative(),
  selection: rangeSchema.optional(),
});
export type AnalysisPlan = z.infer<typeof planSchema>;
export const contentSchema = z.object({
  kind: analysisKind,
  range: rangeSchema,
  text: z.string().trim().min(1),
  model: z.string(),
  taskId: z.string(),
  createdAt: z.number(),
});
export type AnalysisContent = z.infer<typeof contentSchema>;
export function contentKey(item: Pick<AnalysisContent, 'range' | 'kind'>) {
  const {first, start, last, end} = item.range;
  return [item.kind, first, start, last, end].join(':');
}

export function blockRange(
  doc: DocumentSnapshot,
  first: number,
  last = first,
): TextRange {
  return {first, start: 0, last, end: doc.blocks[last].text.length};
}

export function sections(doc: DocumentSnapshot) {
  const ranges: TextRange[] = [];
  const stack: TextRange[] = [];
  const {blocks} = doc;
  for (const [index, block] of blocks.entries()) {
    if (!block.level) continue;
    while (stack.length && blocks[stack.at(-1)!.first].level! >= block.level) {
      const previous = stack.pop()!;
      previous.last = index - 1;
      previous.end = blocks[index - 1].text.length;
    }
    const range = blockRange(doc, index, blocks.length - 1);
    ranges.push(range);
    stack.push(range);
  }
  if (!ranges.length || ranges[0].first > 0)
    ranges.unshift(blockRange(doc, 0, (ranges[0]?.first ?? blocks.length) - 1));
  return ranges;
}

export function analysisTargets(
  doc: DocumentSnapshot,
  plan: AnalysisPlan,
): TextRange[] {
  const {kind, scope, index, selection} = plan;
  const {blocks} = doc;
  if (!blocks[index]) throw new Error('原文位置已失效。');
  if (scope === 'selection') {
    if (
      kind !== 'explanation' ||
      !selection ||
      selection.first !== index ||
      selection.last < index ||
      !blocks[selection.last] ||
      selection.start > blocks[index].text.length ||
      selection.end > blocks[selection.last].text.length ||
      (selection.last === index && selection.start >= selection.end)
    )
      throw new Error('请重新选取原文。');
    return [selection];
  }
  if (scope === 'block') {
    if (kind !== 'explanation') throw new Error('请选择章节。');
    return [blockRange(doc, index)];
  }
  let range = blockRange(doc, 0, blocks.length - 1);
  if (scope === 'section') {
    let current: TextRange | undefined;
    for (const item of sections(doc)) {
      if (item.first > index) break;
      if (item.last >= index) current = item;
    }
    if (
      !current ||
      (current.first === current.last && blocks[current.first].level)
    )
      throw new Error('当前位置没有可处理的章节。');
    range = current;
    if (kind === 'summary') return [range];
  }
  if (kind === 'summary') {
    const all = sections(doc).filter(
      item => item.first !== item.last || !blocks[item.first].level,
    );
    return all.filter(
      item =>
        !(
          all.length > 1 &&
          item.first === 0 &&
          item.last === blocks.length - 1 &&
          blocks[0].level === 1
        ),
    );
  }
  const targets: TextRange[] = [];
  for (let i = range.first; i <= range.last; i++) {
    if (['paragraph', 'item', 'formula'].includes(blocks[i].kind))
      targets.push(blockRange(doc, i));
  }
  return targets;
}

export function analysisBatches(
  doc: DocumentSnapshot,
  targets: TextRange[],
  limits: {batchChars: number; batchBlocks: number},
) {
  const groups: TextRange[][] = [];
  let size = 0;
  for (const range of targets) {
    const group = groups.at(-1);
    const length =
      range.first === range.last ? range.end - range.start : Infinity;
    if (
      !group ||
      group.length >= limits.batchBlocks ||
      size + length > limits.batchChars ||
      doc.blocks
        .slice(group.at(-1)!.last + 1, range.first)
        .some(block => block.kind === 'heading')
    ) {
      groups.push([range]);
      size = length;
    } else {
      group.push(range);
      size += length;
    }
  }
  return groups;
}
