import {strToU8} from 'fflate';
import type {FileToolWorkspace} from '../../src/features/extensions/fileOperations';

/** 供文件操作/浏览器测试使用的内存 workspace。 */
export function createTestWorkspace(
  entries: Record<string, string> = {},
  mtimes: Record<string, number> = {},
) {
  const files = new Map(Object.entries(entries));
  const workspace = {
    listWorkspacePaths: async () =>
      [...files.keys()].filter(path => path.startsWith('workspace/')),
    listSkillPaths: async () =>
      [...files.keys()].filter(path => path.startsWith('skills/')),
    read: async (path: string) => files.get(path),
    write: async (path: string, content: string) => {
      files.set(path, content);
    },
    remove: async (path: string) => {
      files.delete(path);
    },
    rename: async (from: string, to: string, overwrite: boolean) => {
      const content = files.get(from);
      if (content === undefined) {
        throw new Error('文件不存在。');
      }
      if (!overwrite && files.has(to)) {
        throw new Error('文件已存在。');
      }
      files.set(to, content);
      files.delete(from);
    },
    stat: async (path: string) => {
      const content = files.get(path);
      if (content === undefined) {
        return undefined;
      }
      return {
        size: strToU8(content).length,
        ...(mtimes[path] === undefined ? {} : {mtime: mtimes[path]}),
      };
    },
  } satisfies FileToolWorkspace;
  return {files, workspace};
}
