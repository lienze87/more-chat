import {imageMimeType} from '../extensions/filePaths';

/** 预览后端按这份分类分发；未知扩展名按 UTF-8 文本处理。 */
export type PreviewKind =
  | 'image'
  | 'markdown'
  | 'html'
  | 'json'
  | 'yaml'
  | 'text';

export function previewKind(path: string): PreviewKind {
  if (imageMimeType(path)) {
    return 'image';
  }
  if (/\.(?:md|markdown)$/i.test(path)) {
    return 'markdown';
  }
  if (/\.(?:html?|xhtml)$/i.test(path)) {
    return 'html';
  }
  if (/\.json$/i.test(path)) {
    return 'json';
  }
  if (/\.ya?ml$/i.test(path)) {
    return 'yaml';
  }
  return 'text';
}

/** 有结构化渲染的格式可以切换回原始文本；纯文本和图片没有第二形态。 */
export function supportsTextMode(kind: PreviewKind): boolean {
  return (
    kind === 'markdown' || kind === 'html' || kind === 'json' || kind === 'yaml'
  );
}

/** 分享/下载时使用的 MIME；不含 charset，Android share Intent 更稳妥。 */
export function mimeTypeForKind(kind: PreviewKind, path: string): string {
  switch (kind) {
    case 'image':
      return imageMimeType(path) ?? 'application/octet-stream';
    case 'markdown':
      return 'text/markdown';
    case 'html':
      return 'text/html';
    case 'json':
      return 'application/json';
    case 'yaml':
      return 'application/yaml';
    case 'text':
    default:
      return 'text/plain';
  }
}
