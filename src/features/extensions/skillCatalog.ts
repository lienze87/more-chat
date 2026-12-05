import {fileStorage} from '../../adapters/files/fileStorage';
import {listSkillPaths} from '../../adapters/files/skillFiles';
import type {Skill} from '../../domain/skills/types';
import {skillPathParts} from './filePaths';
import {isSkillManifestPath, parseSkillManifest} from './skillFile';

const byName = (a: Skill, b: Skill) => a.name.localeCompare(b.name);

async function loadSkill(path: string): Promise<Skill | undefined> {
  const name = skillPathParts(path)?.name;
  if (!name) {
    return undefined;
  }
  const raw = await fileStorage.read(path);
  if (raw === undefined) {
    return undefined;
  }
  try {
    const manifest = parseSkillManifest(raw, name);
    return {name, description: manifest.description, enabled: manifest.enabled};
  } catch {
    // 格式无效的 Skill 不进入目录；文件预览会展示具体错误。
    return undefined;
  }
}

/** 扫描 skills/ 下的清单文件，生成内存里的 Skill 目录。 */
export async function loadSkills(): Promise<Skill[]> {
  const paths = (await listSkillPaths()).filter(isSkillManifestPath);
  const skills = await Promise.all(paths.map(loadSkill));
  return skills
    .filter((skill): skill is Skill => skill !== undefined)
    .sort(byName);
}
