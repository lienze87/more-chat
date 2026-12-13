import {z} from 'zod';

const index = z.int().nonnegative();
export const rangeSchema = z.object({
  first: index,
  start: index,
  last: index,
  end: index,
});

export const analysisKind = z.enum(['explanation', 'summary']);
export const readingSchema = z.object({
  source: z.string(),
  title: z.string(),
  revision: z.string(),
  section: z.string(),
  visible: z.tuple([index, index]),
  selection: rangeSchema.optional(),
  quote: z.string().optional(),
  truncated: z.boolean().optional(),
  context: z.string(),
  analysis: z.object({kind: analysisKind, text: z.string()}).optional(),
});

export type ReadingContext = z.infer<typeof readingSchema>;
export type TextRange = z.infer<typeof rangeSchema>;
export function sameRange(a: TextRange | undefined, b: TextRange) {
  return (
    a?.first === b.first &&
    a.last === b.last &&
    a.start === b.start &&
    a.end === b.end
  );
}
export type MathNode = string | {tag: string; children: MathNode[]};
export interface ReadingImage {
  src: string;
  alt: string;
  ratio?: number;
}

export interface ReadingBlock {
  images?: ReadingImage[];
  trailingImages?: ReadingImage[];
  equations?: MathNode[];
  spans?: {
    start: number;
    end: number;
    tag: string;
    file?: string;
    url?: string;
  }[];
  inlineMath?: {start: number; end: number; math: MathNode}[];
  kind:
    | 'heading'
    | 'paragraph'
    | 'code'
    | 'item'
    | 'caption'
    | 'table'
    | 'formula';
  text: string;
  level?: number;
  section: string;
}
export interface DocumentSnapshot {
  bytes: number;
  source: string;
  revision: string;
  title: string;
  blocks: ReadingBlock[];
}
export interface ReadingPosition {
  first: number;
  last: number;
  fraction: number;
}
