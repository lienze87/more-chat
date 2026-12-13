import {z} from 'zod';
import {
  analysisKind,
  rangeSchema,
  type DocumentSnapshot,
  type TextRange,
} from './reading';

/** 分片里可能存有旧版本的其它 kind；这里只接受章节总结。 */
export const contentSchema = z.object({
  kind: analysisKind,
  range: rangeSchema,
  text: z.string().trim().min(1),
  model: z.string(),
  taskId: z.string(),
  createdAt: z.number(),
});
export type AnalysisContent = z.infer<typeof contentSchema>;
export function contentKey(range: TextRange) {
  const {first, start, last, end} = range;
  return [first, start, last, end].join(':');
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

/**
 * 总结目标：每节从标题块开始，到下一个同级或更高层级标题为止。
 *
 * 标题之前的正文不参与总结；没有标题的文档按全篇处理。
 */
export function analysisTargets(doc: DocumentSnapshot): TextRange[] {
  const {blocks} = doc;
  if (!blocks.length) throw new Error('原文没有可总结的正文。');
  const titled = sections(doc).filter(
    item => blocks[item.first].level && item.last > item.first,
  );
  if (!titled.length) return [blockRange(doc, 0, blocks.length - 1)];
  const [first] = titled;
  // 一级标题常常包住全部章节，只作目录名，不单独作为总结目标。
  const wrapper =
    titled.length > 1 &&
    blocks[first.first].level === 1 &&
    first.last === blocks.length - 1;
  return wrapper ? titled.slice(1) : titled;
}
