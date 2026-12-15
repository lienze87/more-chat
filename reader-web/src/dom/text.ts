import type {MathNode} from '../../../src/domain/reading';
import type {ReaderMark} from '../../../src/ui/components/reading/readerProtocol';
import {data, emit} from '../bridge/transport';
const {blocks} = data;
const palette = data.colors.marks;
type Fragment = Pick<ReaderMark, 'id' | 'color'> & {start: number; end: number};
function mathElement(node: MathNode): MathMLElement | Text {
  if (typeof node === 'string') return document.createTextNode(node);
  const element = document.createElementNS(
    'http://www.w3.org/1998/Math/MathML',
    node.tag,
  );
  element.append(...node.children.map(mathElement));
  return element;
}
function renderText(el: HTMLElement, i: number, list: Fragment[]) {
  const {text, inlineMath = [], spans = [], kind} = blocks[i];
  if (!list.length && !inlineMath.length && !spans.length && kind !== 'table') {
    el.textContent = text;
    return;
  }
  const boundaries = [
    0,
    text.length,
    ...[...inlineMath, ...spans].flatMap(m => [m.start, m.end]),
  ];
  if (kind === 'table')
    for (const match of text.matchAll(/[\t\n]/g))
      boundaries.push(match.index, match.index + 1);
  for (const row of list) {
    for (const edge of [row.start, row.end]) {
      if (!inlineMath.some(m => edge > m.start && edge < m.end))
        boundaries.push(edge);
    }
  }
  const cuts = Array.from(new Set(boundaries)).sort((a, b) => a - b);
  const children = [];
  for (let j = 1; j < cuts.length; j++) {
    const a = cuts[j - 1],
      b = cuts[j],
      source = text.slice(a, b);
    const active = list.filter(row => row.start < b && row.end > a);
    const formula = inlineMath.find(m => m.start === a);
    let content: string | Element = source;
    if (formula && typeof formula.math !== 'string') {
      const math = mathElement(formula.math) as MathMLElement;
      content = math;
      math.setAttribute('display', 'inline');
      math.setAttribute('data-source', source);
      math.setAttribute('data-offset', String(a));
      math.setAttribute('aria-label', source);
      if (!active.length)
        math.addEventListener('click', () => {
          if (getSelection()?.isCollapsed)
            emit({selection: {first: i, last: i, start: a, end: b}});
        });
    }
    for (const format of spans) {
      if (format.start > a || format.end < b) continue;
      const link = format.file || format.url;
      if (!link && !['code', 'strong', 'em', 's'].includes(format.tag))
        continue;
      const wrapper = document.createElement(
        link && !active.length ? 'a' : format.tag === 'a' ? 'span' : format.tag,
      );
      if (link && !active.length) {
        wrapper.setAttribute('href', '#');
        wrapper.setAttribute(
          'aria-label',
          format.file ? '打开文件 ' + format.file : link!,
        );
        wrapper.addEventListener('click', e => {
          e.preventDefault();
          if (getSelection()?.isCollapsed)
            emit({file: format.file, url: format.url});
        });
      }
      wrapper.append(content);
      content = wrapper;
    }
    if (!active.length) {
      children.push(content);
      continue;
    }
    const span = document.createElement('mark');
    span.append(content);
    span.dataset.start = String(a);
    const shades = active.map(row => palette[row.color]);
    span.style.background =
      shades.length === 1
        ? shades[0]
        : 'linear-gradient(' + shades.join(',') + ')';
    span.addEventListener('click', () => {
      if (getSelection()?.isCollapsed) emit({marks: active.map(row => row.id)});
    });
    children.push(span);
  }
  if (kind !== 'table') {
    el.replaceChildren(...children);
    return;
  }
  const table = document.createElement('span');
  table.style.display = 'table';
  let row: HTMLElement | null = null,
    cell: HTMLElement | null = null;
  for (const [j, child] of children.entries()) {
    if (!row) {
      row = document.createElement('span');
      row.className = 'row';
      table.append(row);
    }
    if (!cell) {
      cell = document.createElement('span');
      cell.className = 'cell';
      row.append(cell);
    }
    cell.append(child);
    const raw = text.slice(cuts[j], cuts[j + 1]);
    if (raw === '\t' || raw === '\n') cell = null;
    if (raw === '\n') row = null;
  }
  el.replaceChildren(table);
}
export const nodes = blocks.map((block, i) => {
  const el = document.createElement(
    block.level ? 'h' + block.level : block.kind === 'code' ? 'pre' : 'p',
  );
  if (block.equations?.length) {
    for (const equation of block.equations) {
      const math = mathElement(equation);
      if (math instanceof Element) math.setAttribute('display', 'block');
      el.append(math);
    }
    el.setAttribute('aria-label', block.text);
    el.addEventListener('click', () => {
      const list = marked.get(i);
      if (list?.length) emit({marks: list.map(row => row.id)});
      else
        emit({
          selection: {first: i, last: i, start: 0, end: block.text.length},
        });
    });
  } else renderText(el, i, []);
  el.dataset.index = String(i);
  el.className = block.kind;
  return el;
});
let marked = new Map<number, Fragment[]>();
export function drawMarks(items: ReaderMark[]) {
  const fragments = new Map<number, Fragment[]>();
  for (const item of items) {
    const {first, last, start, end} = item.range;
    for (let i = first; i <= last; i++) {
      if (!nodes[i]) continue;
      const list = fragments.get(i) || [];
      list.push({
        id: item.id,
        color: item.color,
        start: i === first ? start : 0,
        end: i === last ? end : blocks[i].text.length,
      });
      fragments.set(i, list);
    }
  }
  for (const i of new Set([...marked.keys(), ...fragments.keys()])) {
    const el = nodes[i],
      list = fragments.get(i) || [];
    if (JSON.stringify(marked.get(i)) === JSON.stringify(list)) continue;

    if (blocks[i].equations?.length) {
      el.style.backgroundColor = list.length ? palette[list[0].color] : '';
    } else {
      renderText(el, i, list);
    }
  }
  marked = fragments;
}
