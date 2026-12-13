import MarkdownIt from 'markdown-it';
import {parseFragment, type DefaultTreeAdapterTypes} from 'parse5';
import {READING} from '../../config/appConfig';
import type {MathNode, ReadingBlock, ReadingImage} from '../../domain/reading';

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

type InlineSource = {start: number; text: string; node: Element};

function plainText(node: Node, inline?: InlineSource[], offset = 0): string {
  if (inline && 'tagName' in node && node.tagName === 'math') {
    const text = plainText(node);
    inline.push({start: offset, text, node});
    return text;
  }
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
  let text = '';
  for (const child of node.childNodes)
    text += plainText(child, inline, offset + text.length);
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

function paperImage(node: Element, source: string): ReadingImage | undefined {
  const src = attribute(node, 'src');
  const id = source.match(
    /^https:\/\/arxiv\.org\/html\/(\d{4}\.\d{4,5}(?:v\d+)?)$/,
  )?.[1];
  if (!src || !id) return;
  try {
    const relative = /^(?:\.\/)?\d{4}\.\d{4,5}(?:v\d+)?\//.test(src);
    const url = new URL(src, relative ? source : source + '/');
    const paper = url.pathname.match(
      /^\/html\/(\d{4}\.\d{4,5}(?:v\d+)?)\/.+\.(png|jpe?g|gif|webp|svg)$/i,
    )?.[1];
    if (
      url.origin !== 'https://arxiv.org' ||
      url.username ||
      url.password ||
      !paper ||
      (paper !== id && paper.split('v')[0] !== id)
    )
      return;
    const ratio =
      Number(attribute(node, 'width')) / Number(attribute(node, 'height'));
    return {
      src: url.href,
      alt: attribute(node, 'alt') || '论文插图',
      ratio: Number.isFinite(ratio) && ratio > 0 ? ratio : undefined,
    };
  } catch {
    return;
  }
}

export function parseDocument(raw: string, markdown: boolean, paperUrl = '') {
  const html = markdown ? new MarkdownIt({html: false}).render(raw) : raw;
  const root = parseFragment(html);
  const body = markdown ? root : article(root.childNodes);
  if (!body) throw new Error('没有找到论文正文，请检查原文链接。');
  const blocks: ReadingBlock[] = [];
  // 插图附着到相邻正文块，保持旧快照的块编号与标注偏移。
  let pending: ReadingImage[] = [];
  function collectImages(node: Node) {
    if (!('tagName' in node) || skip.has(node.tagName)) return;
    if (node.tagName === 'img') {
      const image = paperImage(node, paperUrl);
      if (image) pending.push(image);
    } else node.childNodes.forEach(collectImages);
  }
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
    if (!markdown && (kind || node.tagName === 'img')) collectImages(node);
    if (!kind) {
      node.childNodes.forEach(visit);
      return;
    }
    const sources: InlineSource[] = [];
    const rawText = plainText(
      node,
      kind === 'formula' || kind === 'code' || kind === 'table'
        ? undefined
        : sources,
    );
    let text = rawText.trim();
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
    // 仅附加排版信息，索引始终基于原有空白归一化后的 UTF-16 文本。
    const inline = sources.flatMap(source => {
      const value = source.text.trim().replace(/\s+/g, ' ');
      const start = rawText
        .slice(
          0,
          source.start + source.text.length - source.text.trimStart().length,
        )
        .trimStart()
        .replace(/\s+/g, ' ').length;
      const math = equations(source.node)[0];
      if (
        !value ||
        !text.startsWith(value, start) ||
        !math ||
        typeof math === 'string' ||
        !math.children.length
      )
        return [];
      return [{start, end: start + value.length, math}];
    });
    let base = 0;
    while (text) {
      let end = Math.min(text.length, READING.blockChars);
      if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1])) end--;
      const inlineMath = inline
        .filter(item => item.start >= base && item.end <= base + end)
        .map(item => ({
          math: item.math,
          start: item.start - base,
          end: item.end - base,
        }));
      blocks.push({
        ...(pending.length ? {images: pending} : {}),
        ...(inlineMath.length ? {inlineMath} : {}),
        kind,
        text: text.slice(0, end),
        level,
        section,
        equations: display,
      });
      pending = [];
      base += end;
      text = text.slice(end);
    }
  }
  body.childNodes.forEach(visit);
  if (!blocks.length) throw new Error('文档没有可阅读的正文。');
  if (pending.length) blocks[blocks.length - 1].trailingImages = pending;
  const titleIndex = blocks.findIndex(block => block.level === 1);
  if (!markdown && titleIndex > 0) blocks.push(...blocks.splice(0, titleIndex));
  return blocks;
}
