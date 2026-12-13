import {readAppFile} from '../extensions/appFiles';
import {createId} from '../../adapters/platform/ids';
import {currentPath, localSource, publishLocal} from './localSources';
import {strToU8} from 'fflate';
import {z} from 'zod';
import {readingStorage} from '../../adapters/data/readingStorage';
import {documentHash} from '../../adapters/data/documentHash';
import {arxivProvider} from '../../adapters/api/arxiv';
import {READING, WORKSPACE_ROOT} from '../../config/appConfig';
import type {DocumentSnapshot, ReadingPosition} from '../../domain/reading';
import {parseDocument} from './parseDocument';

export const beginning: ReadingPosition = {first: 0, last: 0, fraction: 0};

class SnapshotError extends Error {}

const originalSchema = z.object({
  revision: z.string().min(1),
  source: z.string().min(1),
  raw: z.string(),
  parserVersion: z.number().optional(),
  documentId: z.string().optional(),
});

let lastDocument: DocumentSnapshot | undefined;

function parseOriginal({
  revision,
  source,
  raw,
  parserVersion,
}: z.infer<typeof originalSchema>): DocumentSnapshot {
  const blocks = parseDocument(
    raw,
    source.startsWith(WORKSPACE_ROOT + '/'),
    source,
    parserVersion ?? 1,
  );
  const title =
    blocks.find(block => block.level === 1)?.text ??
    source.split('/').at(-1) ??
    source;
  return {revision, source, title, blocks, bytes: strToU8(raw).length};
}

export async function loadDocument(
  revision: string,
): Promise<DocumentSnapshot> {
  if (
    lastDocument?.revision === revision &&
    !lastDocument.source.startsWith(WORKSPACE_ROOT + '/')
  )
    return lastDocument;
  const stored = await readingStorage.get('version:' + revision);
  if (!stored) throw new SnapshotError('找不到当时的文档版本。');
  try {
    const original = originalSchema.parse(JSON.parse(stored));
    if (original.revision === revision) {
      if (original.source.startsWith(WORKSPACE_ROOT + '/'))
        original.source = await currentPath(
          original.documentId ?? original.source,
          original.source,
        );
      lastDocument = parseOriginal(original);
      return lastDocument;
    }
  } catch {
    throw new SnapshotError('文档原文无法解析，请重新导入。');
  }
  throw new SnapshotError('文档版本不匹配，请重新导入。');
}

export async function prepareMarkdown(source: string, raw: string) {
  const previous = await localSource(source);
  const documentId = previous?.id ?? createId('document');
  const parserVersion = READING.parserVersion;
  const revision = await documentHash(
    JSON.stringify([parserVersion, documentId, raw]),
  );
  const original = {revision, source, raw, parserVersion, documentId};
  const doc = parseOriginal(original);
  let current: DocumentSnapshot | undefined;
  if (previous?.revision) {
    try {
      current = await loadDocument(previous.revision);
    } catch (error) {
      if (!(error instanceof SnapshotError)) throw error;
    }
  }
  async function accept() {
    if ((await readAppFile(source)) !== raw)
      throw new Error('文件已变更，请重新打开。');
    await readingStorage.set('version:' + revision, JSON.stringify(original));
    await publishLocal(source, previous, documentId, revision);
    return doc;
  }
  return {current, doc, accept};
}

async function importPaper(
  source: string,
  signal?: AbortSignal,
  budget?: {remaining: number},
) {
  const raw = await arxivProvider.fetch(source, signal, budget);
  if (signal?.aborted) throw new Error('下载已停止。');
  const parserVersion = READING.parserVersion;
  const revision = await documentHash(
    JSON.stringify([parserVersion, source, raw]),
  );
  const original = {revision, source, raw, parserVersion};
  const doc = parseOriginal(original);
  if (signal?.aborted) throw new Error('下载已停止。');
  await readingStorage.set('version:' + revision, JSON.stringify(original));
  await indexPaper(doc);
  if (signal?.aborted) throw new Error('下载已停止。');
  await readingStorage.set('source:' + source, revision);
  lastDocument = doc;
  return doc;
}

async function cachedDocument(source: string) {
  const revision = await readingStorage.get('source:' + source);
  if (!revision) return undefined;
  try {
    if (arxivProvider.resolve(source)) await readPaperIndex(revision);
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
  const doc = await importPaper(source, signal, budget);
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

async function indexPaper(doc: DocumentSnapshot) {
  const entry = {
    title: doc.title,
    bytes: doc.bytes,
    sections: doc.blocks.flatMap((block, first) =>
      block.kind === 'heading' ? [{first, title: block.section}] : [],
    ),
  };
  await readingStorage.set('catalog:' + doc.revision, JSON.stringify(entry));
}

async function readPaperIndex(revision: string) {
  const stored = await readingStorage.get('catalog:' + revision);
  if (!stored) throw new SnapshotError('论文索引缺失');
  try {
    return paperIndex.parse(JSON.parse(stored));
  } catch {
    throw new SnapshotError('论文索引损坏');
  }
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
      const {title, bytes, sections} = await readPaperIndex(revision);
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
        updatedAt: position.updatedAt,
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

export async function recentPaper(conversationId: string) {
  const revision = await readingStorage.get('recent:' + conversationId);
  if (!revision) return;
  const {title} = await readPaperIndex(revision);
  return {revision, title};
}

export const savePosition = (revision: string, position: ReadingPosition) =>
  readingStorage.set(
    'position:' + revision,
    JSON.stringify({...position, updatedAt: Date.now()}),
  );
export async function loadPosition(
  revision: string,
): Promise<ReadingPosition & {updatedAt: number}> {
  const value = await readingStorage.get('position:' + revision);
  if (!value) return {...beginning, updatedAt: 0};
  try {
    const position = JSON.parse(value);
    if (
      Number.isInteger(position.first) &&
      position.first >= 0 &&
      position.last >= position.first &&
      Number.isFinite(position.updatedAt) &&
      Number.isFinite(position.fraction)
    )
      return position;
  } catch {
    // 阅读进度损坏时仍可从头阅读。
  }
  return {...beginning, updatedAt: 0};
}
