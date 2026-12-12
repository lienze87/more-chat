import {READING} from '../../src/config/appConfig';
import {parseDocument} from '../../src/features/reading/parseDocument';

const root =
  '<math alttext="\\sqrt{d_{k}}"><msqrt><msub><mi>d</mi><mi>k</mi></msub></msqrt></math>';

it('行内公式保留原文偏移，区分重复文本和嵌套公式', () => {
  const [block] = parseDocument(
    '<article><p>  😀 √d_k  \n <em>' +
      root +
      '</em> 与 ' +
      root +
      '。</p></article>',
    false,
  );
  expect(block.text).toBe('😀 √d_k √d_k 与 √d_k。');
  expect(block.inlineMath?.map(({start, end}) => [start, end])).toEqual([
    [8, 12],
    [15, 19],
  ]);
  expect(block.inlineMath?.[0].math).toMatchObject({
    tag: 'math',
    children: [{tag: 'msqrt', children: [{tag: 'msub'}]}],
  });
});

it('分块后公式使用块内坐标，纯文本不推断数学格式', () => {
  const prefix = 'a'.repeat(READING.blockChars);
  const blocks = parseDocument(
    '<article><p>' + prefix + 'x ' + root + '</p></article>',
    false,
  );
  expect(blocks[0].inlineMath).toBeUndefined();
  expect(blocks[1].inlineMath).toMatchObject([{start: 2, end: 6}]);
  const [code] = parseDocument('    d_k + x^2', true);
  expect(code).toMatchObject({kind: 'code', text: 'd_k + x^2'});
  expect(code.inlineMath).toBeUndefined();
});
