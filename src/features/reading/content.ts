import {create} from 'zustand';
import {z} from 'zod';
import {readingStorage} from '../../adapters/data/readingStorage';
import {READING} from '../../config/appConfig';
import {
  contentKey,
  contentSchema,
  planSchema,
  type AnalysisContent,
  type AnalysisPlan,
} from '../../domain/readingContent';

const mode = z.enum(['expanded', 'collapsed', 'hidden']);
const preferences = z.object({explanation: mode, summary: mode});
export type ContentModes = z.infer<typeof preferences>;
const checkpoint = z.object({
  id: z.string(),
  plan: planSchema,
  replace: z.boolean().optional(),
  model: z.string(),
  title: z.string(),
});
export type Checkpoint = z.infer<typeof checkpoint>;
type ContentState = {
  items: Record<string, AnalysisContent>;
  modes: ContentModes;
  pending: Checkpoint[];
};
export const emptyContent: ContentState = {
  items: {},
  modes: {explanation: 'expanded', summary: 'expanded'},
  pending: [],
};
export const useContent = create<Record<string, ContentState>>(() => ({}));
const loading = new Map<string, Promise<ContentState>>();
const prefix = (revision: string) =>
  'analysis:' + revision + ':v' + READING.analysis.promptVersion + ':';
const shardSchema = z.array(contentSchema);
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
  const pending: Checkpoint[] = [];
  let modes = emptyContent.modes;
  for (const key of keys) {
    const raw = await readingStorage.get(key);
    if (!raw) continue;
    const value = JSON.parse(raw);
    if (key === base + 'modes') modes = preferences.parse(value);
    else if (key === base + 'pending')
      pending.push(...z.array(checkpoint).parse(value));
    else
      for (const item of shardSchema.parse(value))
        items[contentKey(item)] = item;
  }
  return publish(revision, {items, modes, pending});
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

export async function setContentMode(
  revision: string,
  kind: AnalysisPlan['kind'],
  value: ContentModes['summary'],
) {
  const current = await loadContent(revision);
  const modes = {...current.modes, [kind]: value};
  await readingStorage.set(prefix(revision) + 'modes', JSON.stringify(modes));
  publish(revision, {modes});
}

export async function savePending(
  revision: string,
  task: Checkpoint,
  remove = false,
) {
  const current = await loadContent(revision);
  const pending = current.pending.filter(item => item.id !== task.id);
  if (!remove) pending.push(task);
  await readingStorage.set(
    prefix(revision) + 'pending',
    JSON.stringify(pending),
  );
  publish(revision, {pending});
}

export async function saveContent(
  revision: string,
  item: AnalysisContent,
  remove = false,
  signal?: AbortSignal,
) {
  const id = contentKey(item);
  const key =
    prefix(revision) +
    Math.floor(item.range.first / READING.analysis.shardSize);
  await loadContent(revision);
  await readingStorage.update(key, raw => {
    if (signal?.aborted) throw new Error('处理已暂停。');
    const values = raw ? shardSchema.parse(JSON.parse(raw)) : [];
    const rest = values.filter(value => contentKey(value) !== id);
    if (!remove) rest.push(item);
    return JSON.stringify(rest);
  });
  const items = {...useContent.getState()[revision].items};
  if (remove) delete items[id];
  else items[id] = item;
  publish(revision, {items});
}
