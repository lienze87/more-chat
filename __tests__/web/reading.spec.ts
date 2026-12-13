import {expect, test} from 'playwright/test';

test('跨章节选文提问、引用往返和恢复阅读', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('https://arxiv.org/html/**', route =>
    route.fulfill({
      contentType: 'text/html',
      headers: {'access-control-allow-origin': '*'},
      body:
        '<article><h1>Attention Is All You Need</h1><p>What is attention?</p><p>Second paragraph.</p>' +
        '<p>Other text for scrolling</p>'.repeat(30) +
        '<h2>Definition</h2><p>Scaled dot product</p></article>',
    }),
  );
  await page.route('**/models', route => route.fulfill({json: {data: []}}));
  let sent = '';
  await page.route('**/chat/completions', async route => {
    const messages = route.request().postDataJSON().messages;
    const last = messages.at(-1);
    const query = last.role === 'user';
    if (query) sent = last.content;
    const delta = query
      ? {
          tool_calls: [
            {
              index: 0,
              id: 'lookup',
              type: 'function',
              function: {
                name: 'document',
                arguments: JSON.stringify({op: 'search', query: 'Scaled'}),
              },
            },
          ],
        }
      : {
          content:
            '解释见[方法章节](morechat-ref:' +
            JSON.parse(last.content).blocks[0].ref +
            ')',
        };
    await route.fulfill({
      contentType: 'text/event-stream',
      body:
        'data: ' +
        JSON.stringify({
          choices: [
            {index: 0, delta, finish_reason: query ? 'tool_calls' : 'stop'},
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
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-library').click();
  await page.getByTestId('library-import').click();
  await page.getByPlaceholder('论文链接或编号').fill('1706.03762v7');
  await page.getByText('打开', {exact: true}).click();
  const frame = page.frameLocator('iframe[title="阅读正文"]');
  const paragraph = frame.getByText('What is attention?');
  await paragraph.evaluate(el => {
    const selection = el.ownerDocument.getSelection()!;
    selection.setBaseAndExtent(
      el.firstChild!,
      5,
      el.nextElementSibling!.nextElementSibling!.firstChild!,
      6,
    );
  });
  await page.getByTestId('reader-解释').click();
  const citation = page.getByText('§ Definition', {exact: true});
  await expect(citation).toBeVisible();
  expect(sent).toContain('is attention?\\nSecond');
  await citation.click();
  await expect(frame.getByText('Scaled dot product')).toBeInViewport();
  await page.getByTestId('reader-return').click();
  await expect(paragraph).toBeInViewport();
  const discussion = frame.getByRole('button', {name: '查看讨论'}).first();
  await expect(discussion).toBeVisible();
  await page.getByTestId('reader-display').click();
  await page.getByText('隐藏讨论入口', {exact: true}).click();
  await expect(discussion).toBeHidden();
  await page.getByTestId('reader-display').click();
  await page.getByText('显示讨论入口', {exact: true}).click();
  await discussion.click();
  await expect(page.getByTestId('reader-source')).toBeInViewport();
  await page.reload();
  await page.getByTestId('open-drawer').click();
  await page
    .getByText(/解释这段选文/)
    .first()
    .click();
  await citation.click();
  await expect(frame.getByText('Scaled dot product')).toBeInViewport();
});
