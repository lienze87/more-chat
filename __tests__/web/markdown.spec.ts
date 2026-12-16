import {expect, test, type Page} from 'playwright/test';

test('预览与阅读共用数学排版和文件链接，只有明确选择才切换版本', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('**/models', route => route.fulfill({json: {data: []}}));
  await page.route('**/chat/completions', route =>
    route.fulfill({
      contentType: 'text/event-stream',
      body:
        'data: ' +
        JSON.stringify({
          choices: [
            {
              index: 0,
              delta: {content: '请打开 `workspace/a.md`'},
              finish_reason: 'stop',
            },
          ],
        }) +
        '\n\ndata: [DONE]\n\n',
    }),
  );
  const button = (id: string) => page.getByTestId(id);
  const click = (name: string) =>
    page.getByText(name, {exact: true}).last().click();
  const frame = page.frameLocator('iframe[title="阅读正文"]');
  for (const [index, title] of ['原版', '新版', '新版', '新版'].entries()) {
    await page.goto('/');
    await seedMarkdown(page, title);
    await button('open-drawer').click();
    await button('drawer-files').click();
    await click('工作区');
    await click('a.md');
    if (index === 1) await click('继续阅读当前版本');
    if (index === 2) await click('打开新版本');
    await expect(frame.locator('h1')).toHaveText(index < 2 ? '原版' : '新版');
    if (index !== 0) continue;
    await expect(frame.locator('strong')).toHaveText('公式');
    await expect(frame.locator('math msup')).toHaveCount(1);
    await expect
      .poll(() =>
        frame
          .locator('img')
          .evaluate(el => (el as HTMLImageElement).naturalWidth),
      )
      .toBe(1);
    await frame.locator('math msub').click();
    await expect(button('reader-marks')).toHaveAttribute(
      'aria-label',
      '添加标注',
    );
    await expect(button('reader-翻译')).toHaveCount(0);
    await expect(button('reader-panel')).toHaveCount(0);
    await expect(button('reader-exit')).toBeVisible();
    await expect(button('reader-collaborate')).toHaveCount(0);
    await button('reader-exit').click();
    await button('page-back').click();
    await button('page-back').click();
    await button('open-drawer').click();
    await button('drawer-settings').click();
    await button('settings-category-api').click();
    await button('settings-api-key').fill('sk-test');
    await page.getByLabel('保存 API Key').click();
    await button('page-back').last().click();
    await button('page-back').click();
    await button('composer-input').fill('打开 a.md');
    await button('composer-send').click();
    await page.getByLabel('打开文件 workspace/a.md').click();
    await expect(button('reader-preview-page')).toHaveCount(0);
    await expect(button('reader-panel')).toBeVisible();
    await frame.locator('math msub').click();
    await expect(button('reader-提问')).toContainText('$d_k$');
    await page.getByLabel('移除选文').click();
    await frame.getByText('打开笔记').click();
    await expect(frame.locator('h1')).toHaveText('另一篇');
    await expect(button('reader-panel')).toBeVisible();
  }
});

async function seedMarkdown(page: Page, title: string) {
  await page.evaluate(
    heading =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('morechat-files');
        req.onupgradeneeded = () => req.result.createObjectStore('files');
        req.addEventListener('error', () => reject(req.error));
        req.addEventListener('success', () => {
          const tx = req.result.transaction('files', 'readwrite');
          const store = tx.objectStore('files');
          store.put(
            '# ' +
              heading +
              '\n\n**公式** $d_k$ [打开笔记](./b.md)\n\n$$x^2$$\n\n![插图](./img.png)',
            'workspace/a.md',
          );
          store.put(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGhsAAAAASUVORK5CYII=',
            'workspace/img.png',
          );
          store.put('# 另一篇', 'workspace/b.md');
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
        });
      }),
    title,
  );
}

test('对话中的 Markdown 链接直接进入协作模式', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('**/models', route => route.fulfill({json: {data: []}}));
  await page.route('**/chat/completions', route =>
    route.fulfill({
      contentType: 'text/event-stream',
      body:
        'data: ' +
        JSON.stringify({
          choices: [
            {
              index: 0,
              delta: {content: '请打开 `workspace/a.md`'},
              finish_reason: 'stop',
            },
          ],
        }) +
        '\n\ndata: [DONE]\n\n',
    }),
  );
  await page.goto('/');
  await seedMarkdown(page, '对话文档');
  const button = (id: string) => page.getByTestId(id);
  await button('open-drawer').click();
  await button('drawer-settings').click();
  await button('settings-category-api').click();
  await button('settings-api-key').fill('sk-test');
  await page.getByLabel('保存 API Key').click();
  await button('page-back').last().click();
  await button('page-back').click();
  await button('composer-input').fill('打开文件');
  await button('composer-send').click();
  await page.getByLabel('打开文件 workspace/a.md').click();
  await expect(
    page.frameLocator('iframe[title="阅读正文"]').locator('h1'),
  ).toHaveText('对话文档');
  await expect(button('reader-panel')).toBeVisible();
  await expect(button('reader-preview-page')).toHaveCount(0);
});

test('宽屏独立预览支持标注、源文本和相对链接返回', async ({page}) => {
  await page.setViewportSize({width: 1200, height: 800});
  await page.goto('/');
  await seedMarkdown(page, '独立文档');
  const button = (id: string) => page.getByTestId(id);
  await button('open-drawer').click();
  await button('drawer-files').click();
  await page.getByText('工作区', {exact: true}).last().click();
  await page.getByText('a.md', {exact: true}).click();
  const frame = page.locator('iframe[title="阅读正文"]').last().contentFrame();
  await expect(frame.locator('h1')).toHaveText('独立文档');
  await page.getByLabel('查看文本').click();
  await expect(page.getByText(/# 独立文档/)).toBeVisible();
  await page.getByLabel('查看预览').click();
  await frame.locator('math msub').click();
  await button('reader-marks').click();
  await button('annotation-text').fill('预览批注');
  await button('annotation-save').click();
  await expect(frame.locator('aside')).toContainText('预览批注');
  await expect(frame.getByText('追问')).toHaveCount(0);
  await frame.getByText('打开笔记').click();
  await expect(frame.locator('h1')).toHaveText('另一篇');
  await button('page-back').last().click();
  await expect(frame.locator('h1')).toHaveText('独立文档');
  await expect(button('reader-collaborate')).toHaveCount(0);
  await button('reader-exit').click();
  await expect(button('reader-preview-page')).toHaveCount(0);
});
