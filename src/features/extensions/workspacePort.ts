import {toByteArray} from 'base64-js';
import {strToU8} from 'fflate';
import {fileStorage} from '../../adapters/files/fileStorage';
import {listWorkspacePaths} from '../../adapters/files/workspaceFiles';
import {SKILLS_ROOT, WORKSPACE_ROOT} from '../../config/appConfig';
import type {SkillPackage} from '../../domain/skills/types';
import {readAppFile, type SkillAccess} from './appFiles';
import type {FileToolWorkspace} from './fileOperations';
import {imageMimeType} from './filePaths';

/**
 * 构造文件操作端口。
 *
 * 模型工具和工作区浏览器共用这一份映射，避免 UI 直接摸 `fileStorage`
 * 而绕过路径校验、Skill 权限和串行 mutation。
 */
export function createWorkspacePort(
  skills: readonly SkillPackage[] = [],
  skillAccess: SkillAccess = 'all',
): FileToolWorkspace {
  const accessibleSkills =
    skillAccess === 'all' ? skills : skills.filter(skill => skill.enabled);

  return {
    listWorkspacePaths,
    skillPaths: accessibleSkills.flatMap(skill =>
      Object.keys(skill.files).map(
        path => `${SKILLS_ROOT}/${skill.name}/${path}`,
      ),
    ),
    read: path => readAppFile(path, skills, {skillAccess}),
    write: (path, content) => fileStorage.write(path, content),
    remove: path => fileStorage.remove(path),
    rename: (from, to, overwrite) => fileStorage.rename(from, to, overwrite),
    async stat(path) {
      if (path.startsWith(`${WORKSPACE_ROOT}/`)) {
        return fileStorage.stat(path);
      }
      const content = await readAppFile(path, skills, {skillAccess});
      if (content === undefined) {
        return undefined;
      }
      return {
        size: imageMimeType(path)
          ? toByteArray(content).length
          : strToU8(content).length,
      };
    },
  };
}
