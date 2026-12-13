import {moveLocalSource} from '../reading/localSources';
import {fileStorage} from '../../adapters/files/fileStorage';
import {listSkillPaths as listStoredSkillPaths} from '../../adapters/files/skillFiles';
import {listWorkspacePaths} from '../../adapters/files/workspaceFiles';
import type {Skill} from '../../domain/skills/types';
import {readAppFile} from './appFiles';
import type {FileToolWorkspace} from './fileOperations';
import {skillPathParts} from './filePaths';
import {isSkillManifestPath} from './skillFile';

export interface WorkspacePortOptions {
  /** 覆盖 skills/ 的可见范围；模型工具用 `enabledSkillPaths` 只暴露已启用的 Skill。 */
  listSkillPaths?: () => Promise<string[]>;
  /** 某个 Skill 的清单被写入、删除或重命名后触发，用于刷新内存里的目录。 */
  onSkillChanged?: () => Promise<void> | void;
}

/** 只保留已启用 Skill 的文件路径，供模型工具使用；目录本身仍按存储读取。 */
export function enabledSkillPaths(
  skills: () => readonly Skill[],
): () => Promise<string[]> {
  return async () => {
    const names = new Set(
      skills()
        .filter(skill => skill.enabled)
        .map(skill => skill.name),
    );
    return (await listStoredSkillPaths()).filter(path => {
      const target = skillPathParts(path);
      return target !== null && names.has(target.name);
    });
  };
}

/**
 * 构造文件操作端口。
 *
 * 模型工具与文件页共用这一份映射，避免 UI 直接摸 `fileStorage`
 * 而绕过路径校验和串行 mutation。Skill 的可见范围与目录刷新由调用方注入：
 * 只有 SKILL.md 变化才会改变目录，参考文件写入不触发刷新。
 */
export function createWorkspacePort({
  listSkillPaths = listStoredSkillPaths,
  onSkillChanged,
}: WorkspacePortOptions = {}): FileToolWorkspace {
  const notify = async (paths: readonly string[]) => {
    if (!onSkillChanged || !paths.some(isSkillManifestPath)) {
      return;
    }
    try {
      await onSkillChanged();
    } catch (error) {
      // 目录刷新失败不影响已经落盘的写入。
      console.warn('[skills] 刷新目录失败', error);
    }
  };

  return {
    listWorkspacePaths,
    listSkillPaths,
    read: path => readAppFile(path),
    async write(path, content) {
      await fileStorage.write(path, content);
      await notify([path]);
    },
    async remove(path) {
      await fileStorage.remove(path);
      await moveLocalSource(path);
      await notify([path]);
    },
    async rename(from, to, overwrite) {
      await fileStorage.rename(from, to, overwrite);
      await moveLocalSource(from, to);
      await notify([from, to]);
    },
    stat: path => fileStorage.stat(path),
  };
}
