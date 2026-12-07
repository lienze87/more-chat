import {relativeTimeLabel} from './text';

/** 文件大小的中文展示；未知大小返回空串，交给调用方决定是否隐藏。 */
export function formatFileSize(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/**
 * 修改时间的相对展示。不用 `Intl.RelativeTimeFormat`：Hermes 的 Intl 能力随平台版本波动。
 */
export function formatModifiedTime(
  mtime: number | undefined,
  now = Date.now(),
): string {
  if (mtime === undefined || !Number.isFinite(mtime)) return '';
  const diff = now - mtime;
  const label = diff < 0 ? undefined : relativeTimeLabel(diff);
  return label ?? formatDate(new Date(mtime));
}

const pad = (value: number) => String(value).padStart(2, '0');

function formatDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
