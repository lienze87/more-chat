import {expect, test, type Page} from 'playwright/test';

async function openLibrary(page: Page) {
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-files').click();
  await page.getByTestId('files-library').click();
  await expect(page.getByTestId('library-import')).toBeVisible();
  await expect(page.getByTestId('files-search-open')).toHaveCount(0);
}

test('资料库支持导入、搜索、重复链接去重及无网络续读', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  let requests = 0;
  await page.route('https://arxiv.org/html/**', async route => {
    requests++;
    await route.fulfill({
      contentType: 'text/html',
      headers: {'access-control-allow-origin': '*'},
      body: '<article><h1>Attention Is All You Need</h1><p>Reading sample</p></article>',
    });
  });
  await page.goto('/');
  await openLibrary(page);
  await expect(page.getByText('还没有缓存论文')).toBeVisible();

  for (const url of [
    'https://arxiv.org/abs/1706.03762v7',
    'https://arxiv.org/pdf/1706.03762v7.pdf',
  ]) {
    await page.getByTestId('library-import').click();
    await page.getByPlaceholder('论文链接或编号').fill(url);
    await page.getByText('打开', {exact: true}).click();
    await expect(page.getByTestId('reader-contents')).toBeVisible();
    await expect(page.getByTestId('reader-panel')).toHaveCount(0);
    await page.getByTestId('page-back').last().click();
    await expect(page.getByTestId('paper-1706.03762v7')).toBeVisible();
  }
  await page.getByTestId('page-back').click();
  await page.getByTestId('files-search-open').click();
  const search = page.getByTestId('files-search-input');
  await search.fill('missing');
  await expect(page.getByText('没有找到文件')).toBeVisible();
  await page.getByTestId('files-search-clear').click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await search.fill('attention');
  await expect(page.getByTestId('paper-1706.03762v7')).toBeVisible();
  await search.fill('1706.03762');
  await expect(page.getByTestId('paper-1706.03762v7')).toBeVisible();
  await page.getByTestId('files-search-close').click();
  await page.reload();
  await openLibrary(page);
  await page.context().setOffline(true);
  await page.getByTestId('paper-1706.03762v7').click();
  await expect(
    page.frameLocator('iframe[title="阅读正文"]').getByText('Reading sample'),
  ).toBeVisible();
  expect(requests).toBe(1);
});

test('按索引恢复章节并从原文渲染公式，缺失索引或快照时提示重新导入', async ({
  page,
}) => {
  await page.emulateMedia({colorScheme: 'dark'});
  await page.goto('/');
  await page.getByTestId('open-drawer').waitFor();
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('morechat-reading');
      request.onupgradeneeded = () =>
        request.result.createObjectStore('snapshots');
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('snapshots', 'readwrite');
        const store = transaction.objectStore('snapshots');
        const source = 'https://arxiv.org/html/1706.03762v7';
        store.put('paper', 'source:' + source);
        store.put('unindexed', 'source:https://arxiv.org/html/1234.56788');
        store.put(
          JSON.stringify({
            revision: 'unindexed',
            source: 'https://arxiv.org/html/1234.56788',
            raw: '<article><p>No index</p></article>',
          }),
          'version:unindexed',
        );
        store.put(
          JSON.stringify({
            title: 'Example',
            bytes: 140,
            sections: [{first: 1, title: 'Methods'}],
          }),
          'catalog:paper',
        );
        store.put('lost', 'source:https://arxiv.org/html/1234.56789');
        store.put('local', 'source:workspace/local.md');
        store.put(
          JSON.stringify({
            source,
            revision: 'paper',
            raw: '<article><h1>Example</h1><h2>Methods</h2><p>Value <math alttext="x^2"><msup><mi>x</mi><mn>2</mn></msup></math></p></article>',
          }),
          'version:paper',
        );
        store.put(
          JSON.stringify({first: 1, last: 1, fraction: 0, updatedAt: 1}),
          'position:paper',
        );
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.addEventListener('error', () => reject(transaction.error));
      };
      request.addEventListener('error', () => reject(request.error));
    });
  });
  await openLibrary(page);
  await expect(page.getByTestId('paper-1706.03762v7')).toBeVisible();
  await expect(page.getByText(/2 篇论文的缓存无法读取/)).toBeVisible();
  await expect(page.getByTestId('paper-1706.03762v7')).toContainText(
    '上次读到 Methods',
  );
  await page.getByTestId('paper-1706.03762v7').click();
  await expect(page.getByTestId('reader-contents')).toBeVisible();
  await expect(
    page.frameLocator('iframe[title="阅读正文"]').locator('math msup'),
  ).toBeVisible();
});

test('资料库置顶当前会话最近阅读的一篇，搜索时不重复展示', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('https://arxiv.org/html/**', route =>
    route.fulfill({
      contentType: 'text/html',
      headers: {'access-control-allow-origin': '*'},
      body:
        '<article><h1>' +
        (route.request().url().endsWith('1706.03762v7')
          ? 'First paper'
          : 'Second paper') +
        '</h1><p>Sample</p></article>',
    }),
  );
  await page.goto('/');
  await expect(page.getByTestId('open-reader')).toHaveCount(0);
  await openLibrary(page);
  for (const id of ['1706.03762v7', '1234.56789']) {
    await expect(page.getByTestId('library-recent')).toHaveCount(0);
    await page.getByTestId('library-import').click();
    await page.getByPlaceholder('论文链接或编号').fill(id);
    await page.getByText('打开', {exact: true}).click();
    await expect(page.getByTestId('reader-contents')).toBeVisible();

    await page.getByTestId('reader-collaborate').click();
    await expect(page.getByTestId('reader-preview-page')).toHaveCount(0);
    await page.getByTestId('page-back').click();
    await openLibrary(page);
  }
  const recent = page.getByTestId('paper-1234.56789');
  await expect(page.getByTestId('library-recent')).toBeVisible();
  await expect(page.locator('[data-testid^="paper-"]').first()).toContainText(
    'Second paper',
  );
  await expect(recent).toHaveCount(1);
  await page.getByTestId('page-back').click();
  await page.getByTestId('files-search-open').click();
  const search = page.getByTestId('files-search-input');
  await search.fill('First');
  await expect(page.getByTestId('library-recent')).toHaveCount(0);
  await expect(recent).toHaveCount(0);
  await page.getByTestId('files-search-clear').click();
  await page.getByTestId('files-search-close').click();
  await page.getByTestId('files-library').click();
  await expect(page.getByTestId('library-recent')).toBeVisible();
  await page.context().setOffline(true);
  await recent.click();
  await expect(
    page
      .frameLocator('iframe[title="阅读正文"]')
      .getByRole('heading', {name: 'Second paper'}),
  ).toBeVisible();
});
