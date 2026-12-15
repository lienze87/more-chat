import {data, emit} from '../bridge/transport';
const {blocks} = data;
function closestBlock(n: Node) {
  return (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>(
    '[data-index]',
  );
}
function selectedRange() {
  const s = getSelection();
  if (!s?.rangeCount || s.isCollapsed) return;
  const r = s.getRangeAt(0);
  const a = closestBlock(r.startContainer),
    b = closestBlock(r.endContainer);
  if (!a || !b) return;
  const first = Number(a.dataset.index),
    last = Number(b.dataset.index);
  function offset(el: HTMLElement, node: Node, n: number, isEnd = false) {
    const math = (node instanceof Element ? node : node.parentElement)?.closest(
      'math[data-source]',
    );
    if (math)
      return (
        Number(math.getAttribute('data-offset')) +
        (isEnd ? math.getAttribute('data-source')!.length : 0)
      );
    const part = document.createRange();
    part.setStart(el, 0);
    part.setEnd(node, n);
    const block = blocks[Number(el.dataset.index)];
    if (!block.inlineMath)
      return Math.min(part.toString().length, block.text.length);
    const prefix = part.cloneContents();
    prefix
      .querySelectorAll('math[data-source]')
      .forEach(m => m.replaceWith(m.getAttribute('data-source')!));
    return Math.min(prefix.textContent.length, block.text.length);
  }
  const start = blocks[first].equations?.length
    ? 0
    : offset(a, r.startContainer, r.startOffset);
  const end = blocks[last].equations?.length
    ? blocks[last].text.length
    : offset(b, r.endContainer, r.endOffset, true);
  return {first, last, start, end};
}
export function selectionBox() {
  const selection = getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return;
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  return {
    top: rect.top,
    bottom: rect.bottom,
    left: rect.left,
    right: rect.right,
  };
}
// 点击公式也能产生引用，只有正文选区消失时才从 selectionchange 清除它。
let hasTextSelection = false;
function clearCollapsedSelection() {
  if (!getSelection()?.isCollapsed) return;
  hasTextSelection = false;
  emit({selection: null});
}
document.addEventListener('selectionchange', () => {
  const selection = selectedRange();
  if (selection) {
    hasTextSelection = true;
    emit({selection, selectionBox: selectionBox()});
  } else if (hasTextSelection) clearCollapsedSelection();
});
addEventListener('pointerup', clearCollapsedSelection);
document.addEventListener('copy', event => {
  const range = selectedRange();
  if (!range || !event.clipboardData) return;
  const {first, last, start, end} = range;
  const text = blocks
    .slice(first, last + 1)
    .map((block, i) =>
      block.text.slice(i ? 0 : start, first + i === last ? end : undefined),
    )
    .join('\n');
  event.clipboardData.setData('text/plain', text);
  event.preventDefault();
});
