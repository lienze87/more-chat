import {fileStorage} from '../../adapters/files/fileStorage';
import {WORKSPACE_ROOT} from '../../config/appConfig';
import {imageMimeType, toLocalFilePath, skillPathParts} from './filePaths';

/**
 * 读取应用内文件：`workspace/` 与 `skills/` 都是真实文件。
 *
 * 工具层与文件预览共用这一入口；Skill 是否启用只影响目录与提示词，
 * 不改变文件本身的可读性。
 */
export async function readAppFile(path: string): Promise<string | undefined> {
  if (path.startsWith(`${WORKSPACE_ROOT}/`)) {
    return fileStorage.read(path);
  }
  return skillPathParts(path) ? fileStorage.read(path) : undefined;
}

export async function readLocalImage(path: string) {
  const mime = imageMimeType(path);
  if (!mime || !toLocalFilePath(path)) return;
  const content = await readAppFile(path);
  return content ? 'data:' + mime + ';base64,' + content : undefined;
}
