import {strToU8} from 'fflate';
import {
  FILE_BROWSER_LIMITS,
  FILE_LIMITS,
  WORKSPACE_ROOT,
} from '../../config/appConfig';
import {
  deletePath,
  listDirectory,
  movePath,
  type FileToolWorkspace,
} from '../extensions/fileOperations';
import {FileToolError} from '../extensions/fileToolError';
import {previewKind, type PreviewKind} from './fileKinds';

export interface BrowserEntry {
  path: string;
  name: string;
  type: 'file' | 'directory';
  size?: number;
  mtime?: number;
  kind?: PreviewKind;
}

export interface BrowseResult {
  entries: BrowserEntry[];
  total: number;
  truncated: boolean;
}

// UI 操作没有可取消的生命周期；复用工具层函数时传一个永不 abort 的信号。
const NEVER_ABORT = new AbortController().signal;

const workspacePrefix = `${WORKSPACE_ROOT}/`;

/** 文件页固定为文件夹优先、名称升序。 */
function compareEntries(a: BrowserEntry, b: BrowserEntry): number {
  if (a.type !== b.type) {
    return a.type === 'directory' ? -1 : 1;
  }
  return a.name.localeCompare(b.name);
}

/**
 * 读取目录的全部页；按文件夹优先、名称升序返回，超过展示上限时截断并标记。
 */
export async function browseDirectory(
  workspace: FileToolWorkspace,
  path: string,
): Promise<BrowseResult> {
  const directory = path.replace(/\/+$/, '') || WORKSPACE_ROOT;
  const entries: BrowserEntry[] = [];
  let total = 0;
  let offset = 0;

  for (;;) {
    const page = await listDirectory({path: directory, offset}, workspace);
    total = page.total;
    for (const entry of page.entries) {
      const entryPath = `${directory}/${entry.name}`;
      if (entry.type === 'directory') {
        entries.push({
          path: entryPath,
          name: entry.name,
          type: 'directory',
        });
        continue;
      }
      const mtime =
        entry.mtime === undefined ? undefined : Date.parse(entry.mtime);
      entries.push({
        path: entryPath,
        name: entry.name,
        type: 'file',
        kind: previewKind(entryPath),
        ...(entry.size === undefined ? {} : {size: entry.size}),
        ...(mtime === undefined || Number.isNaN(mtime) ? {} : {mtime}),
      });
    }
    if (
      page.next_offset === null ||
      entries.length >= FILE_BROWSER_LIMITS.maxEntries
    ) {
      break;
    }
    offset = page.next_offset;
  }

  entries.sort(compareEntries);
  const limited = entries.slice(0, FILE_BROWSER_LIMITS.maxEntries);
  return {entries: limited, total, truncated: total > limited.length};
}

/** 按相对路径做不区分大小写的文件名搜索；P0 不扫描内容。 */
export async function searchWorkspace(
  workspace: FileToolWorkspace,
  query: string,
): Promise<BrowseResult> {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return {entries: [], total: 0, truncated: false};
  }
  const paths = await listWorkspacePaths(workspace);
  const matches = paths
    .filter(path => path.startsWith(workspacePrefix))
    // 只匹配工作区内的相对路径，避免 `workspace` 前缀让任意单字符都命中全部文件。
    .filter(path =>
      path.slice(workspacePrefix.length).toLowerCase().includes(needle),
    )
    .sort((a, b) => a.localeCompare(b));
  const capped = matches.slice(0, FILE_BROWSER_LIMITS.maxSearchResults);
  return {
    entries: capped.map(path => ({
      path,
      name: path.slice(path.lastIndexOf('/') + 1),
      type: 'file',
      kind: previewKind(path),
    })),
    total: matches.length,
    truncated: matches.length > capped.length,
  };
}

/** 统计一个文件或目录下的文件数，用于删除确认。 */
export async function countEntries(
  workspace: FileToolWorkspace,
  path: string,
): Promise<number> {
  const target = path.replace(/\/+$/, '');
  const paths = await listWorkspacePaths(workspace);
  return paths.filter(item => item === target || item.startsWith(`${target}/`))
    .length;
}

/** 校验并生成同目录下的新路径；跨目录移动不在 P0 范围。 */
export function renameTarget(path: string, nextName: string): string {
  const name = nextName.trim();
  if (!name) {
    throw new FileToolError('文件名不能为空。');
  }
  if (name === '.' || name === '..' || /[\\/:]/.test(name)) {
    throw new FileToolError('文件名不能包含 /、\\ 或 :。');
  }
  if (Array.from(name).some(char => char < ' ' || char === '\x7f')) {
    throw new FileToolError('文件名包含不可用字符。');
  }
  const directory = path.slice(0, path.lastIndexOf('/'));
  const target = `${directory}/${name}`;
  if (target === path) {
    throw new FileToolError('文件名没有变化。');
  }
  if (strToU8(target).length > FILE_LIMITS.maxPathBytes) {
    throw new FileToolError('文件名过长，请缩短后再试。');
  }
  return target;
}

export async function renameFile(
  workspace: FileToolWorkspace,
  path: string,
  nextName: string,
): Promise<string> {
  const target = renameTarget(path, nextName);
  await movePath(
    {from: path, to: target, overwrite: false},
    workspace,
    NEVER_ABORT,
  );
  return target;
}

export async function deleteEntry(
  workspace: FileToolWorkspace,
  path: string,
  recursive: boolean,
): Promise<{count: number}> {
  const result = await deletePath({path, recursive}, workspace, NEVER_ABORT);
  return {count: result.count};
}

async function listWorkspacePaths(
  workspace: FileToolWorkspace,
): Promise<string[]> {
  try {
    return await workspace.listWorkspacePaths();
  } catch (cause) {
    throw new FileToolError('无法检查工作区文件，请重试。', {cause});
  }
}
