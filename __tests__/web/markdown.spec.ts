import {expect, test} from 'playwright/test';

test('预览与阅读共用数学排版和文件链接，只有明确选择才切换版本', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const button = (id: string) => page.getByTestId(id);
  const click = (name: string) =>
    page.getByText(name, {exact: true}).last().click();
  const frame = page.frameLocator('iframe[title="阅读正文"]');
  for (const [index, title] of ['原版', '新版', '新版', '新版'].entries()) {
    await page.goto('/');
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
    await button('open-drawer').click();
    await button('drawer-files').click();
    await click('工作区');
    await click('a.md');
    await expect(page.locator('math msub')).toHaveCount(1);
    await expect(page.locator('math msup')).toHaveCount(1);
    await expect(page.getByLabel('打开文件 workspace/b.md')).toHaveCount(1);
    await button('read-markdown').click();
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
    await expect(button('reader-提问')).toContainText('$d_k$');
    await page.getByLabel('移除选文').click();
    await frame.getByText('打开笔记').click();
    await expect(page.getByText('另一篇', {exact: true})).toBeVisible();
  }
});
