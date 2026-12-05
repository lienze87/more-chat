import {fileStorage} from './fileStorage';
import {SKILLS_ROOT} from '../../config/appConfig';

const prefix = `${SKILLS_ROOT}/`;

export async function listSkillPaths(): Promise<string[]> {
  return (await fileStorage.keys()).filter(path => path.startsWith(prefix));
}
