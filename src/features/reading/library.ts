import {strToU8} from 'fflate';
import {z} from 'zod';
import {readingStorage} from '../../adapters/data/readingStorage';
import {documentHash} from '../../adapters/data/documentHash';
import {arxivProvider} from '../../adapters/api/arxiv';
import {READING} from '../../config/appConfig';
import type {DocumentSnapshot, ReadingPosition} from '../../domain/reading';
import {parseDocument} from './parseDocument';

export const beginning: ReadingPosition = {first: 0, last: 0, fraction: 0};

class SnapshotError extends Error {}

async function readSnapshot(revision: string) {
  const stored = await readingStorage.get('version:' + revision);
  if (!stored) throw new SnapshotError('找不到当时的文档版本。');
  try {
    const snapshot: DocumentSnapshot & {raw: string} = JSON.parse(stored);
    if (
      snapshot.revision === revision &&
      typeof snapshot.raw === 'string' &&
      Array.isArray(snapshot.blocks) &&
      snapshot.blocks.length
    )
      return snapshot;
  } catch {
    // 旧会话仍有摘录可显示。
  }
  throw new SnapshotError('论文快照损坏，请重新导入。');
}

export async function loadDocument(
  revision: string,
): Promise<DocumentSnapshot> {
  const snapshot = await readSnapshot(revision);
  // 早期快照只保存公式文本。仅在原文与块位置均吻合时补充显示结构。
  if (
    snapshot.raw &&
    snapshot.blocks.some(block => block.kind === 'formula' && !block.equations)
  ) {
    const parsed = parseDocument(snapshot.raw, false);
    snapshot.blocks.forEach((block, i) => {
      if (block.kind === 'formula' && block.text === parsed[i]?.text)
        block.equations = parsed[i].equations;
    });
  }
  snapshot.bytes ??= strToU8(snapshot.raw).length;
  return snapshot;
}

export async function importDocument(
  source: string,
  markdown?: string,
  signal?: AbortSignal,
  budget?: {remaining: number},
) {
  const raw = markdown ?? (await arxivProvider.fetch(source, signal, budget));
  if (signal?.aborted) throw new Error('下载已停止。');
  const revision = await documentHash(
    JSON.stringify([READING.parserVersion, source, raw]),
  );
  const blocks = parseDocument(raw, markdown !== undefined);
  const title =
    blocks.find(block => block.level === 1)?.text ??
    source.split('/').at(-1) ??
    source;
  const doc = {revision, source, title, blocks, bytes: strToU8(raw).length};
  if (signal?.aborted) throw new Error('下载已停止。');
  await readingStorage.set(
    'version:' + revision,
    JSON.stringify({...doc, raw}),
  );
  if (markdown === undefined) await indexPaper(doc, raw);
  if (signal?.aborted) throw new Error('下载已停止。');
  await readingStorage.set('source:' + source, revision);
  return doc;
}

export async function cachedDocument(source: string) {
  const revision = await readingStorage.get('source:' + source);
  if (!revision) return undefined;
  try {
    const doc = await loadDocument(revision);
    return doc.source === source ? doc : undefined;
  } catch (error) {
    if (error instanceof SnapshotError) return undefined;
    throw error;
  }
}

export async function acquirePaper(
  input: string,
  signal?: AbortSignal,
  budget?: {remaining: number},
) {
  const source = arxivProvider.resolve(input);
  if (!source) throw new Error('请输入 arXiv 链接或论文编号。');
  const cached = await cachedDocument(source);
  if (signal?.aborted) throw new Error('下载已停止。');
  if (cached) return {doc: cached, status: 'cached' as const};
  if (budget && budget.remaining <= 0)
    throw new Error('本次回答已达到累计下载大小上限。');
  const doc = await importDocument(source, undefined, signal, budget);
  return {doc, status: 'downloaded' as const};
}

export async function paper(input: string, signal?: AbortSignal) {
  return (await acquirePaper(input, signal)).doc;
}

const paperIndex = z.object({
  title: z.string(),
  bytes: z.int().nonnegative(),
  sections: z.array(
    z.object({first: z.int().nonnegative(), title: z.string()}),
  ),
});

async function indexPaper(doc: DocumentSnapshot, raw: string) {
  const entry = {
    title: doc.title,
    bytes: doc.bytes ?? strToU8(raw).length,
    sections: doc.blocks.flatMap((block, first) =>
      block.kind === 'heading' ? [{first, title: block.section}] : [],
    ),
  };
  await readingStorage.set('catalog:' + doc.revision, JSON.stringify(entry));
  return entry;
}

// 旧版本已有 source 和 version 记录。列表首次访问时只为缺少索引的论文读正文。
async function readPaperIndex(source: string, revision: string) {
  const stored = await readingStorage.get('catalog:' + revision);
  if (stored) {
    try {
      return paperIndex.parse(JSON.parse(stored));
    } catch {
      // 派生索引损坏时用原始快照重建。
    }
  }
  const doc = await readSnapshot(revision);
  if (doc.source !== source) throw new SnapshotError('论文来源不匹配');
  return indexPaper(doc, doc.raw);
}

export interface PaperEntry {
  title: string;
  id: string;
  revision: string;
  bytes: number;
  section?: string;
  updatedAt: number;
}

export async function listPapers() {
  const keys = await readingStorage.keys();
  const available = new Set(keys);
  const entries: PaperEntry[] = [];
  let unavailable = 0;
  for (const key of keys) {
    if (!key.startsWith('source:')) continue;
    const source = key.slice('source:'.length);
    const id = arxivProvider.identifier(source);
    if (!id) continue;
    try {
      const revision = await readingStorage.get(key);
      if (!revision || !available.has('version:' + revision))
        throw new Error('论文快照缺失');
      const {title, bytes, sections} = await readPaperIndex(source, revision);
      const position = await loadPosition(revision);
      let section: string | undefined;
      for (const heading of sections) {
        if (heading.first > position.first) break;
        section = heading.title;
      }
      entries.push({
        id,
        revision,
        title,
        bytes,
        section: position.first > 0 ? section : undefined,
        updatedAt: position.updatedAt ?? 0,
      });
    } catch {
      unavailable++;
    }
  }
  entries.sort(
    (a, b) => b.updatedAt - a.updatedAt || a.title.localeCompare(b.title),
  );
  return {entries, unavailable};
}

export const rememberDocument = (conversationId: string, revision: string) =>
  readingStorage.set('recent:' + conversationId, revision);

export const recentRevision = (conversationId: string) =>
  readingStorage.get('recent:' + conversationId);
export const savePosition = (revision: string, position: ReadingPosition) =>
  readingStorage.set(
    'position:' + revision,
    JSON.stringify({...position, updatedAt: Date.now()}),
  );
export async function loadPosition(
  revision: string,
): Promise<ReadingPosition & {updatedAt?: number}> {
  const value = await readingStorage.get('position:' + revision);
  if (!value) return beginning;
  try {
    const position = JSON.parse(value);
    if (
      Number.isInteger(position.first) &&
      position.first >= 0 &&
      position.last >= position.first &&
      Number.isFinite(position.fraction)
    )
      return position;
  } catch {
    // 阅读进度损坏时仍可从头阅读。
  }
  return beginning;
}
