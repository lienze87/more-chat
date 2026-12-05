export interface ExportFileOptions {
  name: string;
  /** UTF-8 文本，或 base64 图片数据。 */
  content: string;
  mime: string;
  encoding?: 'utf8' | 'base64';
}
