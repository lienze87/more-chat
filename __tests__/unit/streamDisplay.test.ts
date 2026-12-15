import {advance, createCursor} from '../../src/ui/components/streamDisplay';
import {markdown} from '../../src/features/reading/math';
import {
  previewMarkdown,
  stableBoundary,
} from '../../src/ui/components/streamMarkdown';

const words = () => false;
const letters = () => true;

test('正文按英文词、中文和后缀标点显示，代码按字符显示', () => {
  const cursor = createCursor();
  const text = '你，Hello!';
  advance(cursor, text, words, 30, 30);
  expect(cursor.end).toBe(0);
  advance(cursor, text, words, 70, 40);
  expect(cursor.end).toBe(2);
  advance(cursor, text, words, 160, 90);
  expect(cursor.end).toBe(7);
  expect(cursor.runs[0].born).toBe(70);
  const code = createCursor();
  advance(code, 'const a = 3.14', letters, 30, 30);
  expect(code.end).toBe(1);
});

test('分批追加时单调推进，结束后 300ms 内追平，淡入后停止', () => {
  const cursor = createCursor();
  let text = '';
  for (let ms = 20; ms <= 1000; ms += 20) {
    if (ms === 20 || ms === 260 || ms === 700) text += '文字'.repeat(60);
    const before = cursor.end;
    advance(cursor, text, words, ms, 20);
    expect(cursor.end).toBeGreaterThanOrEqual(before);
    expect(cursor.end).toBeLessThan(text.length);
  }
  for (let ms = 1020; ms <= 1300; ms += 20)
    advance(cursor, text, words, ms, 20, 1300 - ms);
  expect(cursor.end).toBe(text.length);
  advance(cursor, text, words, 1700, 400, 0);
  expect(cursor.runs).toEqual([]);
});

test('不会拆开组合表情和代理对', () => {
  const cursor = createCursor();
  advance(cursor, '👩🏽‍💻好', letters, 100, 100);
  expect(cursor.end).toBe(0);
  advance(cursor, '👩🏽‍💻好', letters, 160, 60);
  expect(cursor.end).toBe('👩🏽‍💻'.length);
});

test.each([
  ['正文**', '正文'],
  ['**粗体*', '**粗体**'],
  ['*斜体', '*斜体*'],
  ['内联 `code', '内联 `code`'],
  ['```js\nconst a', ''],
  ['```js\nconst a = 3.14;\n`', '```js\nconst a = 3.14;\n'],
  ['|未完成', ''],
])('仅为流式预览补齐标记 %s', (source, expected) => {
  expect(previewMarkdown(source)).toBe(expected);
});

test('跨分片的英文单词等到边界才出现，最后一个词在结束时显示', () => {
  const cursor = createCursor();
  advance(cursor, 'hel', words, 100, 100);
  expect(cursor.end).toBe(0);
  expect(cursor.waiting).toBe(true);
  advance(cursor, 'hello world', words, 300, 200);
  expect(cursor.end).toBe(6);
  advance(cursor, 'hello world', words, 600, 300, 0);
  expect(cursor.end).toBe(11);
});

test.each([
  ['段落一\n\n段落二', 0],
  ['段落一\n\n段落二\n\n段落三', 1],
  ['段落一\n\n- 条目一\n\n- 条目二', 0],
  ['段落一\n\n```ts\na\n\nb\n```\n\n尾部', 1],
  ['段落一\n\n|A|B|\n|---|---|\n|1|2|\n\n尾部', 1],
  ['# 标题\n\n正文\n\n> 引用\n>\n> 续行\n\n尾部', 2],
])('缓存只在顶层完整块之间切分 %s', (source, expected) => {
  const starts = markdown
    .parse(source, {})
    .flatMap(token =>
      token.level === 0 && token.map && token.nesting !== -1
        ? [token.map[0]]
        : [],
    );
  expect(stableBoundary(source, starts)).toBe(expected);
});
