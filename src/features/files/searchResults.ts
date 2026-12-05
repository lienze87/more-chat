import {WORKSPACE_ROOT} from '../../config/appConfig';
import type {BrowserEntry} from './workspaceBrowser';

export interface SearchGroup {
  /** 相对工作区根目录的目录路径；根目录为空串。 */
  directory: string;
  entries: BrowserEntry[];
}

/** 搜索结果按文件所在目录分组，保持传入顺序（搜索层已按路径排序）。 */
export function groupSearchResults(
  entries: readonly BrowserEntry[],
): SearchGroup[] {
  const groups = new Map<string, BrowserEntry[]>();
  for (const entry of entries) {
    const directory = relativeDirectory(entry.path);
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

export function relativeDirectory(path: string): string {
  if (!path.startsWith(`${WORKSPACE_ROOT}/`)) {
    return '';
  }
  const end = path.lastIndexOf('/');
  if (end <= WORKSPACE_ROOT.length) {
    return '';
  }
  return path.slice(WORKSPACE_ROOT.length + 1, end);
}

export function searchGroupLabel(directory: string): string {
  return directory ? `工作区 / ${directory}` : '工作区';
}
