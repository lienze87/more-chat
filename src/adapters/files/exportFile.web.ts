import {toByteArray} from 'base64-js';
import {FILE_EXPORT_TIMING} from '../../config/appConfig';
import type {ExportFileOptions} from './exportFile.types';

/** Web 端用浏览器下载代替系统分享。 */
export async function exportFile({
  name,
  content,
  mime,
  encoding = 'utf8',
}: ExportFileOptions): Promise<void> {
  const blob =
    encoding === 'base64'
      ? new Blob([new Uint8Array(toByteArray(content))], {type: mime})
      : new Blob([content], {type: `${mime};charset=utf-8`});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(
      () => URL.revokeObjectURL(url),
      FILE_EXPORT_TIMING.webObjectUrlRetentionMs,
    );
  }
}
