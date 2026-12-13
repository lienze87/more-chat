import {renderToString} from 'katex';
import MarkdownIt from 'markdown-it';
import {READING} from '../../config/appConfig';

export function mathMarkup(source: string) {
  const displayMode = source.startsWith('$$') || source.startsWith('\\[');
  const n = source.startsWith('$') && !displayMode ? 1 : 2;
  try {
    const markup = renderToString(source.slice(n, -n), {
      output: 'mathml',
      displayMode,
      trust: false,
      strict: 'ignore',
      maxExpand: READING.mathMaxExpand,
      maxSize: READING.mathMaxSize,
    });
    return markup
      .slice(markup.indexOf('<math'), markup.lastIndexOf('</math>') + 7)
      .replace(/<annotation\b[^>]*>[\s\S]*?<\/annotation>/g, '');
  } catch {
    return undefined;
  }
}

export const markdown = new MarkdownIt({html: false});
markdown.inline.ruler.before('escape', 'tex', (state, silent) => {
  const {src, pos} = state;
  const pair = src.slice(pos, pos + 2);
  const close =
    pair === '\\('
      ? '\\)'
      : pair === '\\['
        ? '\\]'
        : pair === '$$'
          ? '$$'
          : src[pos] === '$'
            ? '$'
            : '';
  if (!close) return false;
  const start = pos + close.length;
  if (close === '$' && /\s/.test(src[start])) return false;
  let end = src.indexOf(close, start);
  while (end !== -1 && src[end - 1] === '\\')
    end = src.indexOf(close, end + close.length);
  if (
    end <= start ||
    end + close.length > state.posMax ||
    end - start > READING.blockChars
  )
    return false;
  if (
    close === '$' &&
    (/\s/.test(src[end - 1]) ||
      /\d/.test(src[end + 1]) ||
      src.slice(start, end).includes('\n'))
  )
    return false;
  if (!silent) {
    const token = state.push('tex', 'math', 0);
    token.meta = {start: pos};
    token.content = src.slice(pos, end + close.length);
  }
  state.pos = end + close.length;
  return true;
});
markdown.renderer.rules.tex = (tokens, i) => {
  const source = tokens[i].content;
  const markup = mathMarkup(source);
  const text = markdown.utils.escapeHtml(source);
  return markup
    ? markup.replace('<math ', () => '<math alttext="' + text + '" ')
    : text;
};
