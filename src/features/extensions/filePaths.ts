import {strToU8} from 'fflate';
import {FILE_LIMITS, SKILLS_ROOT, WORKSPACE_ROOT} from '../../config/appConfig';

export function relativePath(path: string): string {
  if (
    !path ||
    strToU8(path).length > FILE_LIMITS.maxPathBytes ||
    /[\\:]/.test(path) ||
    Array.from(path).some(char => char < ' ' || char === '\x7f') ||
    path.split('/').some(part => !part || part === '.' || part === '..')
  ) {
    throw new Error('请使用有效的相对路径，例如 workspace/notes.md。');
  }
  return path;
}

export function localPath(path: string): string {
  const root = path.split('/', 1)[0];
  if (root !== WORKSPACE_ROOT && root !== SKILLS_ROOT) {
    throw new Error('请指定以 workspace/ 或 skills/ 开头的应用内路径。');
  }
  return relativePath(path);
}

export const isTextPath = (path: string): boolean =>
  /\.(?:md|markdown|txt|json|jsonl|csv|tsv|yaml|yml|xml|html|css|ini|toml|log)$/i.test(
    path,
  );

export function imageMimeType(path: string): string | undefined {
  const extension = path.split('.').at(-1)?.toLowerCase();
  switch (extension) {
    case 'png':
    case 'gif':
    case 'webp':
      return `image/${extension}`;
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    default:
      return undefined;
  }
}

export interface SkillFilePath {
  name: string;
  relative: string;
}

/**
 * 把 `skills/<名称>/<相对路径>` 拆成 Skill 名称与包内路径。
 *
 * 工具层与文件预览共用这份解析，避免两处对 Skill 路径的约定漂移。
 */
export function skillPathParts(path: string): SkillFilePath | null {
  if (!path.startsWith(`${SKILLS_ROOT}/`)) {
    return null;
  }
  const [name, ...parts] = path.slice(SKILLS_ROOT.length + 1).split('/');
  const relative = parts.join('/');
  return name && relative ? {name, relative} : null;
}

export function toLocalFilePath(path: string): string | null {
  if (!path.startsWith(`${WORKSPACE_ROOT}/`) && !skillPathParts(path)) {
    return null;
  }
  try {
    return localPath(path);
  } catch {
    return null;
  }
}

export function toLocalFileLink(path: string, source?: string) {
  if (toLocalFilePath(path)) return path;
  if (!source || !path.startsWith('./')) return null;
  return toLocalFilePath(
    source.slice(0, source.lastIndexOf('/') + 1) + path.slice(2),
  );
}

export function localFilePathFromHref(
  href: string,
  source?: string,
): string | null {
  try {
    const path = decodeURIComponent(href);
    if (
      source &&
      !path.startsWith('/') &&
      !path.startsWith(WORKSPACE_ROOT + '/') &&
      !path.startsWith(SKILLS_ROOT + '/') &&
      !path.startsWith('./') &&
      !path.startsWith('#') &&
      !path.includes(':')
    )
      return toLocalFileLink('./' + path, source);
    return toLocalFileLink(path, source);
  } catch {
    return null;
  }
}

export function pathFromToolArguments(
  args: Record<string, unknown>,
): string | null {
  for (const key of ['path', 'to', 'from'] as const) {
    const value = args[key];
    if (typeof value !== 'string') {
      continue;
    }
    const path = toLocalFileLink(value);
    if (path) {
      return path;
    }
  }
  return null;
}
