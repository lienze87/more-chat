import {create} from 'zustand';
import {readingStorage} from '../../adapters/data/readingStorage';
import {READING} from '../../config/appConfig';
import {
  contentKey,
  contentSchema,
  type AnalysisContent,
} from '../../domain/readingContent';

type ContentState = {
  items: Record<string, AnalysisContent>;
};
export const emptyContent: ContentState = {items: {}};
export const useContent = create<Record<string, ContentState>>(() => ({}));
const loading = new Map<string, Promise<ContentState>>();
const prefix = (revision: string) =>
  'analysis:' + revision + ':v' + READING.analysis.promptVersion + ':';

/** 旧版本可能保存过其它 kind 或缺少字段的条目；逐条校验，跳过无法读取的记录。 */
function parseShard(raw: string | null): AnalysisContent[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const items: AnalysisContent[] = [];
  for (const entry of value) {
    const parsed = contentSchema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
  }
  return items;
}

function publish(revision: string, patch: Partial<ContentState>) {
  const value = {
    ...(useContent.getState()[revision] ?? emptyContent),
    ...patch,
  };
  useContent.setState({[revision]: value});
  return value;
}

async function read(revision: string) {
  const base = prefix(revision);
  const keys = (await readingStorage.keys()).filter(key =>
    key.startsWith(base),
  );
  const items: ContentState['items'] = {};
  for (const key of keys) {
    // 旧版本保存过待继续计划；不再支持暂停/继续后直接忽略。
    if (key === base + 'pending') continue;
    const raw = await readingStorage.get(key);
    if (!raw) continue;
    for (const item of parseShard(raw)) items[contentKey(item.range)] = item;
  }
  return publish(revision, {items});
}
export function loadContent(revision: string) {
  const loaded = useContent.getState()[revision];
  if (loaded) return Promise.resolve(loaded);
  const work =
    loading.get(revision) ??
    read(revision).finally(() => loading.delete(revision));
  loading.set(revision, work);
  return work;
}

export async function saveContent(revision: string, item: AnalysisContent) {
  const id = contentKey(item.range);
  const key =
    prefix(revision) +
    Math.floor(item.range.first / READING.analysis.shardSize);
  await loadContent(revision);
  await readingStorage.update(key, raw => {
    const values = parseShard(raw);
    const rest = values.filter(value => contentKey(value.range) !== id);
    rest.push(item);
    return JSON.stringify(rest);
  });
  const items = {...useContent.getState()[revision].items};
  items[id] = item;
  publish(revision, {items});
}
