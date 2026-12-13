/** 路径最后一段；没有分隔符时返回原值。 */
export function baseName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1);
}
