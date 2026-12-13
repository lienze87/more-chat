import {z} from 'zod';
import {readingStorage} from '../../adapters/data/readingStorage';

import {WORKSPACE_ROOT} from '../../config/appConfig';

const key = 'localSources';
const schema = z.record(
  z.string(),
  z.object({id: z.string(), revision: z.string().optional()}).nullable(),
);
function decode(value: string | null | undefined) {
  return schema.parse(JSON.parse(value || '{}'));
}
async function legacy(path: string) {
  const revision = await readingStorage.get('source:' + path);
  return revision ? {id: path, revision} : null;
}
export async function localSource(path: string) {
  const sources = decode(await readingStorage.get(key));
  return path in sources ? sources[path] : legacy(path);
}
export async function currentPath(id: string, fallback: string) {
  const sources = decode(await readingStorage.get(key));
  return (
    Object.keys(sources).find(path => sources[path]?.id === id) ?? fallback
  );
}
export async function publishLocal(
  path: string,
  previous: Awaited<ReturnType<typeof localSource>>,
  id: string,
  revision: string,
) {
  await readingStorage.update(key, value => {
    const sources = decode(value);
    const current = path in sources ? sources[path] : previous;
    if (
      current?.id !== previous?.id ||
      current?.revision !== previous?.revision
    )
      throw new Error('文件已变更，请重新打开。');
    sources[path] = {id, revision};
    return JSON.stringify(sources);
  });
}
// 旧路径设为空，防止重用文件名时重新拾取旧版 source: 指针。
export async function moveLocalSource(from: string, to?: string) {
  if (!from.startsWith(WORKSPACE_ROOT + '/')) return;
  const [previous, target] = await Promise.all([
    legacy(from),
    to ? legacy(to) : null,
  ]);
  await readingStorage.update(key, value => {
    const sources = decode(value);
    const entry = from in sources ? sources[from] : previous;
    if (to) {
      if (entry || target) sources[to] = entry;
      else delete sources[to];
    }
    if (previous) sources[from] = null;
    else delete sources[from];
    return JSON.stringify(sources);
  });
}
