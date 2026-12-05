import {fileStorage} from '../../adapters/files/fileStorage';
import {listSkillPaths as listStoredSkillPaths} from '../../adapters/files/skillFiles';
import {listWorkspacePaths} from '../../adapters/files/workspaceFiles';
import {SKILLS_ROOT} from '../../config/appConfig';
import type {Skill} from '../../domain/skills/types';
import {readAppFile} from './appFiles';
import type {FileToolWorkspace} from './fileOperations';
import {skillPathParts} from './filePaths';

/** Skill 目录检索的访问级别。 */
export type SkillAccess = 'enabled' | 'all';

export interface WorkspacePortOptions {
  /** 默认 `all`：文件页与文件预览可以看到全部 Skill。 */
  skillAccess?: SkillAccess;
  /** Skill 文件被写入、删除或重命名后触发，用于刷新内存里的 Skill 目录。 */
  onSkillChanged?: () => Promise<void> | void;
}

/**
 * 构造文件操作端口。
 *
 * 模型工具、文件页和文件预览共用这一份映射，避免 UI 直接摸 `fileStorage`
 * 而绕过路径校验、Skill 目录可见性和串行 mutation。Skill 目录由外部 getter
 * 提供，写入 skills/ 后可以立刻看到新的 Skill。
 */
export function createWorkspacePort(
  getSkills: () => readonly Skill[] = () => [],
  {skillAccess = 'all', onSkillChanged}: WorkspacePortOptions = {},
): FileToolWorkspace {
  const changed = async (paths: readonly string[]) => {
    if (
      onSkillChanged &&
      paths.some(path => path.startsWith(`${SKILLS_ROOT}/`))
    ) {
      await onSkillChanged();
    }
  };

  return {
    listWorkspacePaths,
    async listSkillPaths() {
      const stored = await listStoredSkillPaths();
      if (skillAccess === 'all') {
        return stored;
      }
      const names = new Set(
        getSkills()
          .filter(skill => skill.enabled)
          .map(skill => skill.name),
      );
      return stored.filter(path => {
        const target = skillPathParts(path);
        return target !== null && names.has(target.name);
      });
    },
    read: path => readAppFile(path),
    async write(path, content) {
      await fileStorage.write(path, content);
      await changed([path]);
    },
    async remove(path) {
      await fileStorage.remove(path);
      await changed([path]);
    },
    async rename(from, to, overwrite) {
      await fileStorage.rename(from, to, overwrite);
      await changed([from, to]);
    },
    stat: path => fileStorage.stat(path),
  };
}
