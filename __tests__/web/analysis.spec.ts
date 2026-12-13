import {expect, test} from 'playwright/test';

test('章节总结在目录生成和查看，正文不内联显示', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('https://arxiv.org/html/**', route =>
    route.fulfill({
      contentType: 'text/html',
      headers: {'access-control-allow-origin': '*'},
      body:
        '<article><h1>Paper</h1><h2>Intro</h2><p>Alpha</p><p>Beta</p>' +
        '<h2>Method</h2><p>Gamma</p></article>',
    }),
  );
  await page.route('**/models', route => route.fulfill({json: {data: []}}));
  const inputs: string[][] = [];
  await page.route('**/chat/completions', async route => {
    const {messages} = route.request().postDataJSON();
    const {items} = JSON.parse(messages[1].content) as {
      items: {id: string; text: string}[];
    };
    inputs.push(items.map(item => item.text));
    const content = JSON.stringify({
      items: items.map(item => ({id: item.id, text: '总结 ' + item.id})),
    });
    await new Promise(resolve => setTimeout(resolve, 150));
    await route.fulfill({
      contentType: 'text/event-stream',
      body:
        'data: ' +
        JSON.stringify({
          choices: [{index: 0, delta: {content}, finish_reason: 'stop'}],
        }) +
        '\n\ndata: [DONE]\n\n',
    });
  });
  const click = (text: string) => page.getByText(text, {exact: true}).click();
  await page.goto('/');
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-settings').click();
  await page.getByTestId('settings-category-api').click();
  await page.getByTestId('settings-api-key').fill('sk-test');
  await page.getByLabel('保存 API Key').click();
  await page.getByTestId('page-back').last().click();
  await page.getByTestId('page-back').click();
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-files').click();
  await page.getByTestId('files-library').click();
  await page.getByTestId('library-import').click();
  await page.getByPlaceholder('论文链接或编号').fill('1706.03762v7');
  await click('打开');

  await page.getByTestId('reader-contents').click();
  await expect(page.getByTestId('reader-contents-panel')).toBeVisible();
  await page.getByTestId('summary-document').click();
  await expect(page.getByTestId('summary-dialog')).toBeVisible();
  await expect(
    page.getByText('共 2 项，复用 0 项，待生成 2 项。'),
  ).toBeVisible();
  await page.getByTestId('summary-start').click();
  await expect(page.getByText('正在总结', {exact: true})).toBeVisible();
  await expect(page.getByTestId('summary-progress')).toBeVisible();
  await expect(page.getByText('总结完成', {exact: true})).toBeVisible();
  await page.getByTestId('summary-close').click();
  await expect(page.getByTestId('reader-contents-summary')).toHaveCount(2);
  await expect(
    page.getByTestId('reader-contents-summary').first(),
  ).toContainText('总结 b1');
  expect(inputs).toHaveLength(2);

  await page.getByTestId('reader-summary-toggle').first().click();
  await expect(page.getByText('展开全文')).toHaveCount(1);
  await page.getByTestId('page-back').last().click();
  const frame = page.frameLocator('iframe[title="阅读正文"]');
  await expect(frame.locator('[data-analysis]')).toHaveCount(0);
});

test('无标题文档在目录里以文档标题作为唯一条目', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('https://arxiv.org/html/**', route =>
    route.fulfill({
      contentType: 'text/html',
      headers: {'access-control-allow-origin': '*'},
      body: '<article><p>Alpha</p><p>Beta</p></article>',
    }),
  );
  await page.route('**/models', route => route.fulfill({json: {data: []}}));
  await page.route('**/chat/completions', async route => {
    const {messages} = route.request().postDataJSON();
    const {items} = JSON.parse(messages[1].content) as {items: {id: string}[]};
    const content = JSON.stringify({
      items: items.map(item => ({id: item.id, text: '总结 ' + item.id})),
    });
    await route.fulfill({
      contentType: 'text/event-stream',
      body:
        'data: ' +
        JSON.stringify({
          choices: [{index: 0, delta: {content}, finish_reason: 'stop'}],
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
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-files').click();
  await page.getByTestId('files-library').click();
  await page.getByTestId('library-import').click();
  await page.getByPlaceholder('论文链接或编号').fill('1706.03762v7');
  await page.getByText('打开', {exact: true}).click();

  await page.getByTestId('reader-contents').click();
  const row = page.getByTestId('reader-contents-item');
  await expect(row).toHaveCount(1);
  await expect(row).not.toHaveText('');
  await page.getByTestId('summary-document').click();
  await expect(
    page.getByText('共 1 项，复用 0 项，待生成 1 项。'),
  ).toBeVisible();
  await page.getByTestId('summary-start').click();
  await expect(page.getByText('总结完成', {exact: true})).toBeVisible();
  await page.getByTestId('summary-close').click();
  await expect(page.getByTestId('reader-contents-summary')).toHaveCount(1);
});
