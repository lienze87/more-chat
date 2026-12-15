import {READING} from '../../../src/config/appConfig';
import type {ReadingPosition} from '../../../src/domain/reading';
import type {ReaderCommand} from '../../../src/ui/components/reading/readerProtocol';
import {emit} from '../bridge/transport';
import {nodes} from './text';
import {selectionBox} from './selection';
export const main = document.querySelector('main')!;
export function layoutTalks() {
  for (const talk of main.querySelectorAll<HTMLElement>('.talk')) {
    const el = nodes[Number(talk.dataset.block)];
    if (el) talk.style.top = el.offsetTop + 2 + 'px';
  }
}
if (typeof ResizeObserver !== 'undefined')
  new ResizeObserver(layoutTalks).observe(main);
let covered = 0;
export function visible() {
  if (!nodes.length) return;
  const bottom = innerHeight * (1 - covered);
  if (bottom <= 0) return;
  if (!innerHeight || !innerWidth) return;
  let first = nodes.findIndex(node => node.getBoundingClientRect().bottom > 0);
  if (first < 0) first = nodes.length - 1;
  else if (first > 0 && nodes[first].getBoundingClientRect().top >= bottom)
    first--;
  let last = first;
  while (
    last + 1 < nodes.length &&
    nodes[last + 1].getBoundingClientRect().top < bottom
  )
    last++;
  const box = nodes[first].getBoundingClientRect();
  emit({
    position: {
      first,
      last,
      fraction:
        first === 0 && scrollY === 0
          ? 0
          : Math.min(1, Math.max(0, -box.top / box.height)),
    },
  });
  const selected = selectionBox();
  if (selected) emit({selectionBox: selected});
}
export function restore(p: ReadingPosition) {
  resetScroll();
  const el = nodes[p.first];
  if (el)
    scrollTo(
      0,
      p.first === 0 && !p.fraction
        ? 0
        : el.offsetTop + p.fraction * el.offsetHeight,
    );
  visible();
}
export function jump(i: number, start?: number) {
  resetScroll();
  const block = nodes[i];
  if (!block) return;
  const el =
    start === undefined
      ? block
      : block.querySelector('mark[data-start="' + start + '"]') || block;
  el.classList.add('focus');
  if (el !== block) {
    el.scrollIntoView({block: 'center', inline: 'nearest'});
    const box = el.getBoundingClientRect();
    scrollBy(0, box.top - (innerHeight * (1 - covered) - box.height) / 2);
  } else scrollTo(0, Math.max(0, block.offsetTop - 16));
  setTimeout(() => el.classList.remove('focus'), READING.highlightMs);
  visible();
}
let frame: number;
const thresholds = READING.scroll;
let scrollMode: ReaderCommand['scrollMode'] = null;
let origin: number | null = null,
  peak = 0,
  cooldownUntil = 0;
let previousY = offsetY();
function resetScroll() {
  origin = null;
}
function offsetY() {
  return Math.max(
    0,
    Math.min(scrollY, document.documentElement.scrollHeight - innerHeight),
  );
}
function beginScroll() {
  if (!scrollMode || origin !== null) return;
  // Chromium 的被动 wheel 监听器可能在首段位移后才执行。
  origin = peak = previousY;
}
addEventListener('touchstart', resetScroll, {passive: true});
addEventListener(
  'touchmove',
  e => {
    if (e.touches.length === 1) beginScroll();
    else resetScroll();
  },
  {passive: true},
);
addEventListener(
  'wheel',
  e => {
    if (!e.ctrlKey && e.deltaY) beginScroll();
  },
  {passive: true},
);
function trackScroll() {
  const y = (previousY = offsetY());
  visible();
  if (origin === null) return;
  if (!getSelection()?.isCollapsed) {
    resetScroll();
    return;
  }
  if (performance.now() < cooldownUntil) {
    origin = peak = y;
    return;
  }
  // 同向取最远点，微小反向位移不会重复计入累计距离。
  const direction = Math.sign(peak - origin);
  if (!direction || direction * (y - peak) > 0) peak = y;
  else if (direction * (peak - y) >= thresholds.reversalPx) {
    origin = peak;
    peak = y;
  }
  const distance = peak - origin;
  const collapse = scrollMode !== 'compact';
  if (
    collapse
      ? distance >= thresholds.collapsePx
      : distance <= -thresholds.expandPx
  ) {
    resetScroll();
    cooldownUntil = performance.now() + thresholds.cooldownMs;
    emit({compact: collapse});
  }
}
addEventListener('scroll', () => {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(trackScroll);
});
addEventListener('resize', () => {
  resetScroll();
  layoutTalks();
  visible();
});
export function updateViewport(data: ReaderCommand) {
  if (data.scrollMode !== undefined && data.scrollMode !== scrollMode) {
    if (data.scrollMode === 'half') cooldownUntil = 0;
    scrollMode = data.scrollMode;
    resetScroll();
  }
  if (data.covered !== undefined) {
    covered = data.covered;
    main.style.paddingBottom =
      Math.max(0.55, covered) * innerHeight + 16 + 'px';
    document.documentElement.style.scrollPaddingBottom =
      covered * innerHeight + 'px';
    visible();
  }
}
export function preservePosition(update: () => void) {
  // 新增批注或讨论时保持第一段可见原文的屏幕位置。
  const anchor = nodes.find(el => el.getBoundingClientRect().bottom > 0);
  const before = anchor?.getBoundingClientRect().top;
  update();
  if (anchor && before !== undefined && scrollY > 0) {
    const shift = anchor.getBoundingClientRect().top - before;
    if (shift) {
      resetScroll();
      scrollBy(0, shift);
    }
  }
  layoutTalks();
  visible();
}
