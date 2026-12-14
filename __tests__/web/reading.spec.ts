import {expect, test, type Page} from 'playwright/test';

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
  await expect(page.getByTestId('reader-contents')).toBeVisible();
}

test('跨章节选文提问、引用跳转和恢复阅读', async ({page}) => {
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
  await page.getByTestId('drawer-files').click();
  await page.getByTestId('files-library').click();
  await page.getByTestId('library-import').click();
  await page.getByPlaceholder('论文链接或编号').fill('1706.03762v7');
  await page.getByText('打开', {exact: true}).click();
  await page.getByTestId('reader-collaborate').click();
  await expect(page.getByTestId('reader-preview-page')).toHaveCount(0);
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
  await page.getByTestId('composer-input').fill('解释这段选文。');
  await page.getByTestId('composer-send').click();
  const citation = page.getByText('§ Definition', {exact: true});
  await expect(citation).toBeVisible();
  expect(sent).toContain('is attention?\\nSecond');
  await citation.click();
  await expect(frame.getByText('Scaled dot product')).toBeInViewport();
  const discussion = frame.getByRole('button', {name: '查看讨论'}).first();
  await expect(discussion).toBeVisible();
  await discussion.click();
  await expect(page.getByTestId('reader-source')).toBeInViewport();
  await configureReader(page, 'settings-reader-discussions');
  await reopenPaper(page);
  await expect(frame.getByRole('button', {name: '查看讨论'})).toHaveCount(0);
  await page.reload();
  await page.getByTestId('open-drawer').click();
  await page
    .getByText(/解释这段选文/)
    .first()
    .click();
  await citation.click();
  await expect(frame.getByText('Scaled dot product')).toBeInViewport();
});

test('目录页完整显示章节，返回不改变阅读位置，点标题才跳转', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('https://arxiv.org/html/**', route =>
    route.fulfill({
      headers: {'access-control-allow-origin': '*'},
      contentType: 'text/html',
      body:
        '<article><h1>Paper</h1><p>开头段落</p>' +
        '<p>正文内容</p>'.repeat(40) +
        '<h2>Definition</h2><p>Scaled dot product</p></article>',
    }),
  );
  await page.goto('/');
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-files').click();
  await page.getByTestId('files-library').click();
  await page.getByTestId('library-import').click();
  await page.getByPlaceholder('论文链接或编号').fill('1706.03762v7');
  await page.getByText('打开', {exact: true}).click();
  const frame = page.frameLocator('iframe[title="阅读正文"]');
  const heading = frame.locator('h2');
  await expect(heading).toHaveCount(1);
  const scrollY = () =>
    heading.evaluate(el => el.ownerDocument.defaultView!.scrollY);
  await frame
    .locator('p')
    .last()
    .evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
  await expect.poll(scrollY).toBeGreaterThan(0);
  const before = await scrollY();
  await page.getByTestId('reader-contents').click();
  await expect(page.getByTestId('reader-contents-panel')).toBeVisible();
  await expect(page.getByText('文章目录', {exact: true})).toBeVisible();
  await expect.poll(scrollY).toBe(before);
  await page.getByTestId('page-back').last().click();
  await expect(page.getByTestId('reader-contents-panel')).toHaveCount(0);
  await expect.poll(scrollY).toBe(before);
  await page.getByTestId('reader-contents').click();
  await page
    .getByTestId('reader-contents-item')
    .filter({hasText: /^Paper$/})
    .click();
  await expect(page.getByTestId('reader-contents-panel')).toHaveCount(0);
  await expect(frame.getByText('Paper', {exact: true})).toBeInViewport();
});

test('选文工具条浮在选文上方，取消选中后消失', async ({page, context}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({width: 390, height: 844});
  await page.route('https://arxiv.org/html/**', route =>
    route.fulfill({
      headers: {'access-control-allow-origin': '*'},
      contentType: 'text/html',
      body:
        '<article><h1>Paper</h1><p>First paragraph with selected words.</p>' +
        '<p>Second paragraph text.</p></article>',
    }),
  );
  await page.goto('/');
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-files').click();
  await page.getByTestId('files-library').click();
  await page.getByTestId('library-import').click();
  await page.getByPlaceholder('论文链接或编号').fill('1706.03762v7');
  await page.getByText('打开', {exact: true}).click();
  const frame = page.frameLocator('iframe[title="阅读正文"]');
  const paragraph = frame.locator('p').first();
  await paragraph.evaluate(el => {
    const text = el.firstChild!;
    el.ownerDocument.getSelection()!.setBaseAndExtent(text, 6, text, 25);
    el.ownerDocument.dispatchEvent(new Event('selectionchange'));
  });
  const bar = page.getByTestId('reader-selection-bar');
  await expect(bar).toBeVisible();
  const barBox = (await bar.boundingBox())!;
  const frameBox = (await page
    .locator('iframe[title="阅读正文"]')
    .boundingBox())!;
  const selectionTop = await frame.locator('body').evaluate(() => {
    const selection = document.getSelection()!;
    return selection.getRangeAt(0).getBoundingClientRect().top;
  });
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(
    frameBox.y + selectionTop + 1,
  );
  await page.getByTestId('reader-copy').click();
  await expect(page.getByText('已复制')).toBeVisible();
  await frame.locator('p').nth(1).click();
  await expect(bar).toHaveCount(0);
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
  await page.goto('/');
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
});
