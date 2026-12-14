import {readAppFile} from '../../features/extensions/appFiles';
import {prepareMarkdown} from '../../features/reading/library';
import {baseName} from '../../utils/path';
import {showAlert} from '../primitives/dialogStore';

export async function openMarkdown(path: string, content?: string) {
  const raw = content ?? (await readAppFile(path));
  if (raw === undefined) throw new Error('文件已找不到。');
  if (!raw.trim()) throw new Error('此文件为空。');
  const {current, doc, accept} = await prepareMarkdown(path, raw);
  if (!current) return accept();
  if (current.revision === doc.revision) return current;
  const useNew = await new Promise<boolean>(resolve => {
    showAlert('有新的阅读版本', baseName(path), [
      {
        text: '继续阅读当前版本',
        style: 'cancel',
        onPress: () => resolve(false),
      },
      {text: '打开新版本', onPress: () => resolve(true)},
    ]);
  });
  return useNew ? accept() : current;
}
