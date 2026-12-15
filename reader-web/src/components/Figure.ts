import type {ReadingImage} from '../../../src/domain/reading';
import {emit} from '../bridge/transport';
import {layoutTalks} from '../dom/viewport';
const localImages = new Map<string, HTMLImageElement[]>();
const loadImage = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (!isIntersecting) continue;
    loadImage.unobserve(target);
    emit({image: target.getAttribute('data-path')!});
  }
});
export function Figure(props: {image: ReadingImage}) {
  const {src, alt, ratio} = props.image;
  const img = document.createElement('img');
  img.alt = alt;
  img.loading = 'lazy';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('load', layoutTalks);
  if (ratio) {
    img.style.aspectRatio = 'auto ' + ratio;
    img.style.width = '100%';
  }
  img.addEventListener('error', () => {
    img.removeAttribute('style');
    img.alt = '插图加载失败 · ' + alt;
  });
  if (src.startsWith('https://')) img.src = src;
  else {
    img.dataset.path = src;
    const list = localImages.get(src) ?? [];
    list.push(img);
    localImages.set(src, list);
    loadImage.observe(img);
  }
  return img;
}

export function resolveImage(path: string, uri?: string) {
  for (const img of localImages.get(path) ?? []) {
    if (uri) img.src = uri;
    else img.alt = '插图加载失败 · ' + img.alt;
  }
  localImages.delete(path);
}
