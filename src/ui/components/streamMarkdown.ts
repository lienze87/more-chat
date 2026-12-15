import type {ASTNode} from 'react-native-markdown-display';

// 临时补齐仅用于预览，原文、引用位置与复制内容都不变。
export function previewMarkdown(source: string) {
  let fence = '';
  let start = 0;
  for (const match of source.matchAll(/^ {0,3}(`{3,}|~{3,})(.*)$/gm)) {
    if (!fence) {
      fence = match[1];
      start = match.index;
    } else if (match[1].startsWith(fence) && !match[2].trim()) fence = '';
  }
  const line = source.slice(source.lastIndexOf('\n') + 1);
  if (fence) {
    const first = source.indexOf('\n', start);
    if (first < 0 || source.indexOf('\n', first + 1) < 0)
      return source.slice(0, start);
    return line && fence.startsWith(line)
      ? source.slice(0, -line.length)
      : source;
  }
  if (/^ {0,3}(`{1,2}|~{1,2})$/.test(line))
    return source.slice(0, -line.length);
  const rowStart = source.length - line.length;
  const previous =
    rowStart === 0
      ? ''
      : source.slice(source.lastIndexOf('\n', rowStart - 2) + 1, rowStart - 1);
  if (previous.trimStart().startsWith('|') && /^[ |:-]*$/.test(line)) {
    const cells = previous
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|');
    const before = source.slice(0, rowStart - previous.length - 1).trimEnd();
    if (
      cells.length > 1 &&
      !before.split('\n').at(-1)?.trimStart().startsWith('|')
    )
      return source.slice(0, rowStart) + cells.map(() => '---').join('|');
  }
  if (line.trimStart().startsWith('|') && !previous.trimStart().startsWith('|'))
    return source.slice(0, rowStart);
  const stack: string[] = [];
  for (const {0: marker, index} of line.matchAll(/\\.|`+|\*\*?/g)) {
    if (marker.startsWith('\\')) continue;
    if (stack.at(-1) === marker) stack.pop();
    else if (!stack.at(-1)?.startsWith('`')) {
      if (index + marker.length === line.length)
        return source.slice(0, -marker.length) + stack.toReversed().join('');
      if (!/\s/.test(line[index + marker.length])) stack.push(marker);
    }
  }
  return source + stack.toReversed().join('');
}

// 用解析器的顶层块行号定位切点。保留两个块，避免未写完的列表项等改变上一块的归属。
export function stableBoundary(source: string, starts: number[]) {
  if (starts.length < 3) return 0;
  const lines = source.split('\n');
  for (let i = starts.length - 2; i > 0; i--) {
    const line = starts[i];
    if (lines[line - 1] === '') return i;
  }
  return 0;
}

// 以可见文字为进度单位，Markdown 标记不占播放时间。
export function indexMarkdown(nodes: ASTNode[]) {
  let text = '';
  const offsets = new Map<ASTNode, number>();
  const letters: [number, number][] = [];
  function visit(node: ASTNode, table: boolean) {
    const start = text.length;
    offsets.set(node, start);
    if (node.children.length) {
      for (const child of node.children)
        visit(child, table || node.type === 'table');
    } else if (
      ['text', 'code_inline', 'fence', 'code_block'].includes(node.type)
    ) {
      text += node.content;
      if (table || node.type !== 'text') {
        letters.push([start, text.length]);
      }
    } else {
      text += '\n';
    }
  }
  for (const node of nodes) visit(node, false);

  function visible(list: ASTNode[], end: number): ASTNode[] {
    const result: ASTNode[] = [];
    for (const [i, node] of list.entries()) {
      const start = offsets.get(node)!;
      if (start >= end) break;
      if ((offsets.get(list[i + 1]) ?? text.length) <= end) result.push(node);
      else if (node.children.length)
        result.push({...node, children: visible(node.children, end)});
      else if (node.type === 'text') result.push(node);
      else result.push({...node, content: node.content.slice(0, end - start)});
    }
    return result;
  }
  return {
    text,
    offsets,
    byLetter: (index: number) =>
      letters.some(([start, end]) => index >= start && index < end),
    visible: (end: number) => visible(nodes, end),
  };
}
