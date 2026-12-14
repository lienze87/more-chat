import {test, expect, type Page} from 'playwright/test';

async function importPaper(page: Page) {
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-files').click();
  await page.getByTestId('files-library').click();
  await page.getByTestId('library-import').click();
  await page.getByPlaceholder('论文链接或编号').fill('1706.03762v7');
  await page.getByText('打开', {exact: true}).click();
  await page.getByTestId('reader-collaborate').click();
  await expect(page.getByTestId('reader-preview-page')).toHaveCount(0);
}

async function configureReader(page: Page, testID: string) {
  await page.getByTestId('page-back').click();
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-settings').click();
  await page.getByTestId('settings-category-reader').click();
  await page.getByTestId(testID).click();
  await page.getByTestId('page-back').last().click();
  await page.getByTestId('page-back').click();
}

async function reopenPaper(page: Page) {
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-files').click();
  await page.getByTestId('files-library').click();
  await page.getByTestId('paper-1706.03762v7').click();
  await page.getByTestId('reader-collaborate').click();
  await expect(page.getByTestId('reader-preview-page')).toHaveCount(0);
  await expect(page.getByTestId('reader-marks')).toBeVisible();
}

test('跨段批注、重叠选文、离线重开与编辑删除', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('https://arxiv.org/html/**', route =>
    route.fulfill({
      headers: {'access-control-allow-origin': '*'},
      contentType: 'text/html',
      body: '<article><h1>Paper</h1><p>中国😀 Alpha</p><p>Beta and more</p></article>',
    }),
  );
  await page.goto('/');
  async function open() {
    await page.getByTestId('open-drawer').click();
    await page.getByTestId('drawer-files').click();
    await page.getByTestId('files-library').click();
    await page.getByText('Paper', {exact: true}).click();
    await page.getByTestId('reader-collaborate').click();
    await expect(page.getByTestId('reader-preview-page')).toHaveCount(0);
    await expect(page.getByTestId('reader-marks')).toBeVisible();
  }
  await importPaper(page);
  const frame = page.frameLocator('iframe[title="阅读正文"]');
  const paragraphs = frame.locator('p');
  await paragraphs.first().evaluate(el => {
    const selection = el.ownerDocument.getSelection()!;
    selection.setBaseAndExtent(
      el.firstChild!,
      2,
      el.nextElementSibling!.nextElementSibling!.firstChild!,
      4,
    );
  });
  await page.getByTestId('reader-note').click();
  await page.getByTestId('annotation-text').fill('重点内容');
  await page.getByTestId('color-green').click();
  await page.getByTestId('annotation-save').click();
  await expect(frame.locator('mark')).toHaveText(['😀 Alpha', 'Beta']);
  const note = frame.locator('aside.inline-note');
  await expect(note).toHaveCount(1);
  await expect(frame.locator('[data-index="2"] + aside')).toContainText(
    '重点内容',
  );
  await expect(paragraphs.nth(1)).toHaveText('Beta and more');
  await note.getByRole('button', {name: '我的批注'}).click();
  await expect(note.getByText('重点内容')).toBeHidden();
  await note.getByRole('button', {name: '我的批注'}).click();
  await expect(note.getByText('重点内容')).toBeVisible();
  await note.getByText('原文').click();
  await frame
    .locator('mark')
    .first()
    .evaluate(el =>
      el.ownerDocument
        .getSelection()!
        .setBaseAndExtent(el.firstChild!, 3, el.firstChild!, 8),
    );
  const sheet = page.getByTestId('reader-panel');
  await expect(sheet.getByTestId('reader-提问')).toBeVisible();
  const annotation = page.getByTestId('reader-note');
  await expect
    .poll(async () => {
      const action = await annotation.boundingBox();
      const grip = await page.getByTestId('reader-panel-handle').boundingBox();
      return action!.y + action!.height <= grip!.y;
    })
    .toBe(true);
  await annotation.click();
  await expect(page.getByTestId('annotation-save')).toBeVisible();
  await page.getByTestId('color-yellow').click();
  await page.getByTestId('annotation-save').click();
  await expect(frame.locator('mark')).toHaveCount(3);
  await page.reload();
  await open();
  await frame.getByText('Alpha', {exact: true}).click();
  await expect(page.getByTestId('annotation-more')).toHaveCount(0);
  await expect(page.getByTestId('annotation-edit')).toHaveCount(2);
  const [discussBox, editBox, removeBox] = await Promise.all(
    ['annotation-discuss', 'annotation-edit', 'annotation-remove'].map(id =>
      page.getByTestId(id).first().boundingBox(),
    ),
  );
  expect(discussBox!.y).toBeCloseTo(editBox!.y, 0);
  expect(editBox!.y).toBeCloseTo(removeBox!.y, 0);
  await page.getByTestId('annotation-edit').first().click();
  await page.getByTestId('annotation-text').fill('改过的批注');
  await page.getByTestId('annotation-save').click();
  await expect(note).toContainText('改过的批注');
  await configureReader(page, 'settings-reader-note-hidden');
  await open();
  await expect(note).toBeHidden();
  await page.reload();
  await open();
  await expect(note).toHaveCount(1);
  await expect(note).toBeHidden();
  await configureReader(page, 'settings-reader-note-collapsed');
  await open();
  await expect(note.getByText('改过的批注')).toBeHidden();
  await note.getByText('我的批注').click();
  await note.getByText('追问').click();
  await expect(page.getByText('😀 Alpha Beta', {exact: true})).toBeVisible();
  await page.getByTestId('reader-marks').click();
  const filters = page.getByTestId('annotation-filters');
  await filters.click();
  await page.getByRole('button', {name: 'AI', exact: true}).click();
  await expect(page.getByText('没有匹配的标注')).toBeVisible();
  await page.getByRole('button', {name: '全部', exact: true}).click();
  await filters.click();
  await page.getByTestId('annotation-search').fill('改过');
  await page.getByTestId('annotation-remove').click();
  await page.getByText('确认删除', {exact: true}).click();
  await expect(frame.locator('mark')).toHaveText(['Alpha']);
  await expect(note).toHaveCount(0);
});

test('AI 批量标注后用户修改一条，撤销保留修改', async ({page}) => {
  await page.route('https://arxiv.org/html/**', route =>
    route.fulfill({
      headers: {'access-control-allow-origin': '*'},
      contentType: 'text/html',
      body: '<article><h1>Paper</h1><p>Alpha Beta</p></article>',
    }),
  );
  await page.route('**/models', route => route.fulfill({json: {data: []}}));
  let round = 0;
  await page.route('**/chat/completions', route => {
    const tools = round === 0;
    round++;
    const delta = tools
      ? {
          tool_calls: ['Alpha', 'Beta'].map((quote, index) => ({
            index,
            id: 'mark' + index,
            type: 'function',
            function: {
              name: 'reader',
              arguments: JSON.stringify({
                op: 'annotate',
                ref: 'b1',
                quote,
                text: '批注' + quote,
              }),
            },
          })),
        }
      : {content: '标注完毕'};
    return route.fulfill({
      contentType: 'text/event-stream',
      body:
        'data: ' +
        JSON.stringify({
          choices: [
            {index: 0, delta, finish_reason: tools ? 'tool_calls' : 'stop'},
          ],
        }) +
        '\n\ndata: [DONE]\n\n',
    });
  });
  await page.goto('/');
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-settings').click();
  await page.getByTestId('settings-category-api').click();
  await page.getByTestId('settings-api-key').fill('sk-test');
  await page.getByLabel('保存 API Key').click();
  await page.getByTestId('page-back').last().click();
  await page.getByTestId('page-back').click();
  await importPaper(page);
  const frame = page.frameLocator('iframe');
  await expect(frame.getByText('Alpha Beta')).toBeVisible();
  await page.getByTestId('composer-input').fill('标出重点');
  await page.getByTestId('composer-send').click();
  await expect(page.getByText('标注完毕')).toBeVisible();
  await expect(frame.locator('mark')).toHaveCount(2);
  await expect(frame.locator('aside .body')).toHaveText([
    '批注Alpha',
    '批注Beta',
  ]);
  await page.getByTestId('group-view').click();
  await page.getByTestId('annotation-edit').first().click();
  await page.getByTestId('annotation-text').fill('用户编辑');
  await page.getByTestId('annotation-save').click();
  await page.getByTestId('group-undo').click();
  await expect(frame.locator('mark')).toHaveText(['Alpha']);
  await expect(page.getByText(/已撤销 1 条/)).toBeVisible();
  await expect(frame.locator('aside .body')).toHaveText(['用户编辑']);
});

test('行内公式前后保留选文坐标，标注删除和面板切换保留草稿', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const math = '<math alttext="d_{k}"><msub><mi>d</mi><mi>k</mi></msub></math>';
  await page.route('https://arxiv.org/html/**', route =>
    route.fulfill({
      contentType: 'text/html',
      headers: {'access-control-allow-origin': '*'},
      body:
        '<article><h1>Paper</h1><p>😀 d_k  ' +
        math +
        ' 后文 ' +
        math +
        ' 结尾</p></article>',
    }),
  );
  await page.goto('/');
  await importPaper(page);
  const frame = page.frameLocator('iframe[title="阅读正文"]');
  const para = frame.locator('p').first();
  await expect(para.locator('math[display="inline"] msub')).toHaveCount(2);
  await para.locator('math').first().click();
  const quote = page.getByTestId('reader-提问');
  await expect(quote).toContainText('d_k');
  await page.getByTestId('reader-note').click();
  await page.getByTestId('color-blue').click();
  await page.getByTestId('annotation-save').click();
  await expect(para.locator('mark math')).toHaveCount(1);
  await expect(para.locator('mark')).toHaveCSS(
    'background-color',
    'rgb(196, 226, 255)',
  );
  await page.getByTestId('reader-marks').click();
  await page.getByTestId('annotation-remove').click();
  await page.getByText('确认删除', {exact: true}).click();
  await expect(para.locator('mark')).toHaveCount(0);
  await expect(para.locator('math')).toHaveCount(2);
  await para.evaluate(el =>
    el.ownerDocument
      .getSelection()!
      .setBaseAndExtent(el.childNodes[2], 1, el.lastChild!, 3),
  );
  await expect(quote).toContainText('后文 d_k 结尾');
  await quote.click();
  const input = page.getByTestId('composer-input');
  await expect(input).toBeFocused();
  await input.fill('保留我的草稿');
  const handle = page.getByTestId('reader-panel-handle');
  const navigation = page.getByTestId('reader-navigation');
  await expect(navigation).toBeVisible();
  await handle.click({delay: 650});
  await expect(navigation).toBeHidden();
  await handle.click();
  await expect(navigation).toBeVisible();
  await handle.click();
  await expect(input).toHaveValue('保留我的草稿');
  await expect(quote).toContainText('后文 d_k 结尾');
  await expect(input).toHaveValue('保留我的草稿');
});

test('论文插图与滚动联动保持正文视口稳定', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('https://arxiv.org/html/**', route =>
    route.request().resourceType() === 'image'
      ? route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"/>',
        })
      : route.fulfill({
          headers: {'access-control-allow-origin': '*'},
          contentType: 'text/html',
          body:
            '<article><h1>Paper</h1><figure><img src="1706.03762v7/a.svg" width="120" height="60"><figcaption>Figure 1</figcaption></figure>' +
            '<p>正文</p>'.repeat(60) +
            '</article>',
        }),
  );
  await page.goto('/');
  await importPaper(page);
  const frame = page.locator('iframe[title="阅读正文"]');
  const img = frame.contentFrame().locator('img');
  await expect
    .poll(() => img.evaluate(el => (el as HTMLImageElement).naturalWidth))
    .toBe(120);
  await configureReader(page, 'settings-reader-images');
  await reopenPaper(page);
  await expect(img).toBeHidden();
  await configureReader(page, 'settings-reader-images');
  await reopenPaper(page);
  await expect(img).toBeVisible();
  const panel = page.getByTestId('reader-panel');
  const height = () => panel.evaluate(el => el.clientHeight);
  const preview = page.getByTestId('reader-preview');
  await expect(preview).toBeVisible();
  await expect.poll(height).toBeLessThan(180);
  await expect.poll(height).toBeGreaterThan(155);
  const navigation = page.getByTestId('reader-navigation');
  const toolbar = await navigation.boundingBox();
  expect(toolbar!.y + toolbar!.height).toBeLessThan(
    (await panel.boundingBox())!.y,
  );
  const viewport = await frame.boundingBox();
  await frame.hover({position: {x: 140, y: 300}});
  const scrollY = () =>
    img.evaluate(el => el.ownerDocument.defaultView!.scrollY);
  async function wheel(delta: number) {
    const before = await scrollY();
    await page.mouse.wheel(0, delta);
    await expect.poll(scrollY).toBe(before + delta);
  }
  await wheel(20);
  await wheel(-4);
  await wheel(14);
  await expect(preview).toBeVisible();
  await wheel(2);
  await expect(preview).toBeHidden();
  await wheel(400);
  await expect.poll(height).toBeLessThan(100);
  await expect
    .poll(async () => (await navigation.boundingBox())!.y)
    .toBeGreaterThan(toolbar!.y);
  await expect(page.getByTestId('composer-input')).toBeInViewport({ratio: 1});
  expect(await frame.boundingBox()).toEqual(viewport);
  await page.waitForTimeout(310);
  await wheel(-40);
  await wheel(12);
  await wheel(-45);
  await expect(preview).toBeHidden();
  await wheel(-19);
  await expect(preview).toBeVisible();
  await expect.poll(height).toBeGreaterThan(155);
  expect(await scrollY()).toBeGreaterThan(0);
  await page.getByTestId('reader-panel-handle').click();
  await expect.poll(height).toBeGreaterThan(400);
  await page.mouse.move(140, 180);
  await wheel(60);
  await expect.poll(height).toBeLessThan(100);
  const before = await scrollY();
  await page.getByTestId('reader-contents').click();
  await expect(page.getByTestId('reader-contents-panel')).toBeVisible();
  await expect.poll(scrollY).toBe(before);
  await page.getByTestId('page-back').last().click();
  await expect(page.getByTestId('reader-contents-panel')).toHaveCount(0);
  await expect.poll(scrollY).toBe(before);
  await expect(preview).toBeHidden();
  await page.setViewportSize({width: 1120, height: 844});
  await expect(navigation).toBeHidden();
  await expect(page.getByTestId('reader-panel-handle')).toBeHidden();
  await expect(page.getByTestId('reader-contents')).toBeVisible();
  await expect(page.getByTestId('composer-input')).toBeVisible();
});
