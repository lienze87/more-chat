import MarkdownIt from 'markdown-it';
import {parseFragment, type DefaultTreeAdapterTypes} from 'parse5';
import {READING} from '../../config/appConfig';
import type {MathNode, ReadingBlock} from '../../domain/reading';

type Node = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;
const skip = new Set([
  'script',
  'style',
  'noscript',
  'nav',
  'button',
  'svg',
  'template',
  'form',
]);
const attribute = (element: Element, name: string) =>
  element.attrs.find(item => item.name === name)?.value;

// 只保留 MathML 的排版结构和文本，舍弃来源页面的属性与脚本。
const mathTags = new Set([
  'math',
  'mrow',
  'mi',
  'mo',
  'mn',
  'mtext',
  'msub',
  'msup',
  'msubsup',
  'mfrac',
  'msqrt',
  'mroot',
  'mtable',
  'mtr',
  'mtd',
  'mover',
  'munder',
  'munderover',
  'mspace',
]);

function equations(node: Node): MathNode[] {
  if (!('tagName' in node) || skip.has(node.tagName)) return [];
  if (node.tagName !== 'math') return node.childNodes.flatMap(equations);
  function convert(child: Node): MathNode[] {
    if ('value' in child) return [child.value];
    if (!('tagName' in child)) return [];
    if (child.tagName === 'semantics') return child.childNodes.flatMap(convert);
    if (!mathTags.has(child.tagName)) return [];
    return [{tag: child.tagName, children: child.childNodes.flatMap(convert)}];
  }
  return convert(node);
}

function plainText(node: Node): string {
  if ('value' in node) return node.value;
  if (!('tagName' in node) || skip.has(node.tagName)) return '';
  if (node.tagName === 'math' && attribute(node, 'alttext')) {
    return attribute(node, 'alttext')!
      .replace(/\\(?:mathrm|text|operatorname|mathbf)\{([^{}]*)\}/g, '$1')
      .replace(/\\sqrt\{(d_\{k\})\}/g, '√$1')
      .replace(/_\{(\w+)\}/g, '_$1');
  }
  if (node.tagName === 'br') return '\n';
  if (node.tagName === 'img') return attribute(node, 'alt') ?? '';
  const text = node.childNodes.map(plainText).join('');
  if (node.tagName === 'tr') return text.trim() + '\n';
  if (node.tagName === 'td' || node.tagName === 'th') return text.trim() + '\t';
  return text;
}

function article(nodes: Node[]): Element | undefined {
  for (const node of nodes) {
    if (!('tagName' in node)) continue;
    if (node.tagName === 'article') return node;
    const match = article(node.childNodes);
    if (match) return match;
  }
  return undefined;
}

function blockType(node: Element): ReadingBlock['kind'] | undefined {
  if (/^h[1-6]$/.test(node.tagName)) return 'heading';
  switch (node.tagName) {
    case 'p':
      return 'paragraph';
    case 'pre':
      return 'code';
    case 'figcaption':
    case 'caption':
      return 'caption';
    case 'li':
      return 'item';
    case 'table':
      return attribute(node, 'class')?.includes('ltx_eqn')
        ? 'formula'
        : 'table';
    case 'math':
      return 'formula';
    default:
      return undefined;
  }
}

export function parseDocument(raw: string, markdown: boolean) {
  const html = markdown ? new MarkdownIt({html: false}).render(raw) : raw;
  const root = parseFragment(html);
  const body = markdown ? root : article(root.childNodes);
  if (!body) throw new Error('没有找到论文正文，请检查原文链接。');
  const blocks: ReadingBlock[] = [];
  let section = '';
  function visit(node: Node) {
    if (!('tagName' in node) || skip.has(node.tagName)) return;
    if (attribute(node, 'class') === 'ltx_authors') {
      const authors: string[] = [];
      function collectAuthor(child: Node) {
        if (!('tagName' in child)) return;
        if (attribute(child, 'class') === 'ltx_personname') {
          const name = child.childNodes[0];
          if (name && 'value' in name) authors.push(name.value.trim());
        } else child.childNodes.forEach(collectAuthor);
      }
      collectAuthor(node);
      if (authors.length)
        blocks.push({text: authors.join(' · '), kind: 'caption', section});
      return;
    }
    const kind = blockType(node);
    if (!kind) {
      node.childNodes.forEach(visit);
      return;
    }
    let text = plainText(node).trim();
    if (kind === 'table' || kind === 'formula')
      text = text.replace(/ *\n\s*/g, '\n');
    else if (kind !== 'code') text = text.replace(/\s+/g, ' ');
    if (!text) return;
    const level = kind === 'heading' ? Number(node.tagName[1]) : undefined;
    if (level) section = text.slice(0, 200);
    const display =
      kind === 'formula' && text.length <= READING.blockChars
        ? equations(node)
        : undefined;
    while (text) {
      let end = Math.min(text.length, READING.blockChars);
      if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1])) end--;
      blocks.push({
        kind,
        text: text.slice(0, end),
        level,
        section,
        equations: display,
      });
      text = text.slice(end);
    }
  }
  body.childNodes.forEach(visit);
  if (!blocks.length) throw new Error('文档没有可阅读的正文。');
  const titleIndex = blocks.findIndex(block => block.level === 1);
  if (!markdown && titleIndex > 0) blocks.push(...blocks.splice(0, titleIndex));
  return blocks;
}
