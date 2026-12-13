import {
  LIBRARY_ROOT,
  SKILLS_ROOT,
  WORKSPACE_ROOT,
} from '../../config/appConfig';

export interface SearchGroup<T extends {path: string}> {
  directory: string;
  entries: T[];
}

/** 搜索结果按文件所在目录分组，保持传入顺序（搜索层已按路径排序）。 */
export function groupSearchResults<T extends {path: string}>(
  entries: readonly T[],
): SearchGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const directory = directoryOf(entry.path);
    const group = groups.get(directory);
    if (group) {
      group.push(entry);
    } else {
      groups.set(directory, [entry]);
    }
  }
  return [...groups].map(([directory, grouped]) => ({
    directory,
    entries: grouped,
  }));
}

/** 文件所在目录的完整路径；不含目录分隔符时返回空串。 */
export function directoryOf(path: string): string {
  const end = path.lastIndexOf('/');
  return end <= 0 ? '' : path.slice(0, end);
}

export function searchGroupLabel(directory: string): string {
  if (!directory) {
    return '文件';
  }
  if (directory === WORKSPACE_ROOT) {
    return '工作区';
  }
  if (directory.startsWith(`${WORKSPACE_ROOT}/`)) {
    return `工作区 / ${directory.slice(WORKSPACE_ROOT.length + 1)}`;
  }
  if (directory === SKILLS_ROOT) {
    return '技能';
  }
  if (directory.startsWith(`${SKILLS_ROOT}/`)) {
    return `技能 / ${directory.slice(SKILLS_ROOT.length + 1)}`;
  }
  if (directory === LIBRARY_ROOT) {
    return '资料库';
  }
  return directory;
}
