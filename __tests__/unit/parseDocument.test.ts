import {READING} from '../../src/config/appConfig';
import {
  analysisParts,
  parseDocument,
} from '../../src/features/reading/parseDocument';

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

it('arXiv 插图复用图注坐标，限制到当前论文并保留宽高比', () => {
  const source = 'https://arxiv.org/html/1706.03762v7';
  const html = `<article><h1>Title</h1><figure>
    <img src="1706.03762v7/Figures/a.png" alt="模型" width="912" height="1344">
    <img src="https://example.org/x.png"><img src="/html/1234.56789/x.png">
    <img src="javascript:alert(1)"><img src="Figures/b.jpg">
    <figcaption>Figure 1</figcaption></figure><p>正文</p></article>`;
  const blocks = parseDocument(html, false, source);
  expect(blocks.map(block => block.text)).toEqual([
    'Title',
    'Figure 1',
    '正文',
  ]);
  expect(blocks[1].images).toEqual([
    {src: source + '/Figures/a.png', alt: '模型', ratio: 912 / 1344},
    {src: source + '/Figures/b.jpg', alt: '论文插图'},
  ]);
  expect(
    parseDocument('![alt](https://example.org/a.jpg)', true)[0].images,
  ).toBeUndefined();
});

it('TeX 支持行内、块级和根式，代码和货币不参与排版', () => {
  const blocks = parseDocument(
    '😀 $d_k$ 和 \\(\\sqrt{x}\\)\n\n$$x^2$$\n\n$5 和 $10\n\n~~~\n  $d_k$\n\n~~~',
    true,
  );
  expect(
    blocks[0].inlineMath?.map(m => blocks[0].text.slice(m.start, m.end)),
  ).toEqual(['$d_k$', '\\(\\sqrt{x}\\)']);
  expect(blocks[1]).toMatchObject({kind: 'formula', text: '$$x^2$$'});
  expect(blocks[1].equations).toHaveLength(1);
  expect(blocks[2].inlineMath).toBeUndefined();
  expect(blocks[3].text).toBe('  $d_k$\n');
  expect(blocks[3].inlineMath).toBeUndefined();
});

it('生成内容保留行内代码，重复公式只在正文排版', () => {
  const parts = analysisParts('`$x$` and $x$');
  expect(parts?.[0]).toBe('`$x$` and ');
  expect(parts?.[1]).toMatchObject({source: '$x$', display: false});
});
