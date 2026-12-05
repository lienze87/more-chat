import {strToU8} from 'fflate';
import {
  FILE_BROWSER_LIMITS,
  FILE_LIMITS,
  WORKSPACE_ROOT,
} from '../../config/appConfig';
import {
  listDirectoryChildren,
  movePath,
  readEntryMetadata,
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

const workspacePrefix = `${WORKSPACE_ROOT}/`;

/** 文件页先按文件夹优先、名称升序截断，再读取展示项的元数据。 */
export async function browseDirectory(
  workspace: FileToolWorkspace,
  path: string,
): Promise<BrowseResult> {
  const {directory, children} = await listDirectoryChildren(
    path.replace(/\/+$/, '') || WORKSPACE_ROOT,
    workspace,
  );
  children.sort(([a, aType], [b, bType]) =>
    aType === bType ? a.localeCompare(b) : aType === 'directory' ? -1 : 1,
  );
  const entries = children
    .slice(0, FILE_BROWSER_LIMITS.maxEntries)
    .map(([name, type]): BrowserEntry => {
      const entryPath = directory === '.' ? name : `${directory}/${name}`;
      return {path: entryPath, name, type};
    });
  const batchSize = FILE_LIMITS.directoryPageItems;
  for (let offset = 0; offset < entries.length; offset += batchSize) {
    await Promise.all(
      entries.slice(offset, offset + batchSize).map(async entry => {
        if (entry.type === 'file') {
          entry.kind = previewKind(entry.path);
          Object.assign(entry, await readEntryMetadata(workspace, entry.path));
        }
      }),
    );
  }
  return {
    entries,
    total: children.length,
    truncated: children.length > entries.length,
  };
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
    new AbortController().signal,
  );
  return target;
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
