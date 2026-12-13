import {test, expect} from 'playwright/test';

test('新对话查找并下载论文，跨轮检索、离线回放和会话隔离', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const url = 'https://arxiv.org/abs/1706.03762v7';
  let downloads = 0;
  let step = 0;
  let revision = '';
  const requestTool = (name: string, args: object) => ({
    tool_calls: [
      {
        index: 0,
        id: 'tool-' + step,
        type: 'function',
        function: {name, arguments: JSON.stringify(args)},
      },
    ],
  });
  await page.route('**/models', route => route.fulfill({json: {data: []}}));
  await page.route('**/tools/search', route =>
    route.fulfill({
      json: {results: [{url, title: 'Attention', summary: 'Transformer'}]},
    }),
  );
  await page.route('https://arxiv.org/html/**', route => {
    downloads++;
    return route.fulfill({
      headers: {'access-control-allow-origin': '*'},
      contentType: 'text/html',
      body:
        '<article><h1>Attention Is All You Need</h1><p>Introduction</p>' +
        '<p>Test paragraph</p>'.repeat(30) +
        '<h2>Scaling</h2><p>Dot product variance</p>' +
        '<p>More text after the target</p>'.repeat(30) +
        '</article>',
    });
  });
  await page.route('**/chat/completions', async route => {
    const {messages, tools} = route.request().postDataJSON();
    expect(
      tools.map((tool: {function: {name: string}}) => tool.function.name),
    ).toEqual(expect.arrayContaining(['download', 'document']));
    const last = messages.at(-1);
    const result = last.role === 'tool' ? JSON.parse(last.content) : null;
    function next() {
      switch (step++) {
        case 0:
          return requestTool('web_search', {query: 'site:arxiv.org Attention'});
        case 1:
          return requestTool('download', {url: result.results[0].url});
        case 2:
          expect(result).toMatchObject({
            status: 'downloaded',
            document_id: 'arxiv:1706.03762v7',
            version: 'v7',
            format: 'html',
          });
          expect(result.raw).toBeUndefined();
          revision = result.revision_id;
          return requestTool('download', {url: '1706.03762v7'});
        case 3:
          expect(result.status).toBe('cached');
          return {content: '已保存论文'};
        case 4:
          return requestTool('document', {op: 'list'});
        case 5:
          expect(result.documents).toHaveLength(1);
          return requestTool('document', {
            op: 'search',
            revision_id: result.documents[0].revision_id,
            query: 'variance',
          });
        case 6:
          expect(result.revision_id).toBe(revision);
          return {
            content:
              '参见[缩放依据](morechat-ref:' + result.blocks[0].ref + ')',
          };
        case 7:
          return requestTool('document', {op: 'list'});
        default:
          expect(result.documents).toEqual([]);
          return {content: '此会话没有论文'};
      }
    }
    const delta = next();
    await route.fulfill({
      contentType: 'text/event-stream',
      body:
        'data: ' +
        JSON.stringify({
          choices: [
            {
              index: 0,
              delta,
              finish_reason: 'tool_calls' in delta ? 'tool_calls' : 'stop',
            },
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
  async function ask(text: string) {
    await page.getByTestId('composer-input').fill(text);
    await page.getByTestId('composer-send').click();
  }
  await ask('查找并保存注意力论文');
  await expect(page.getByText('已保存论文', {exact: true})).toBeVisible();
  await expect(page.getByTestId('download-open')).toHaveCount(1);
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-files').click();
  await page.getByTestId('files-library').click();
  await expect(page.getByTestId('paper-1706.03762v7')).toBeVisible();
  await page.getByTestId('page-back').click();
  await page.getByTestId('page-back').click();
  // 下载卡片中的「查看资料库」进入同一个文件管理分区。
  await page.getByTestId('download-library').last().click();
  await expect(page.getByTestId('paper-1706.03762v7')).toBeVisible();
  await page.getByTestId('page-back').click();
  await page.getByTestId('page-back').click();
  await ask('解释缩放');
  await expect(page.getByText('§ Scaling', {exact: true})).toBeVisible();
  await expect(page.getByTestId('client-tool-document')).toHaveCount(0);
  await page.getByText('已查阅原文 2 次').click();
  await expect(page.getByTestId('client-tool-document')).toHaveCount(2);
  await expect(page.getByText(/b\d+ · Scaling/)).toBeVisible();
  await page.getByTestId('new-conversation').click();
  await ask('列出关联文档');
  await expect(page.getByText('此会话没有论文', {exact: true})).toBeVisible();
  await page.reload();
  await page.getByTestId('open-drawer').click();
  await page
    .getByText(/查找并保存注意力论文/)
    .first()
    .click();
  await page.context().setOffline(true);
  const link = page.getByText('§ Scaling', {exact: true});
  await expect(page.locator('iframe')).toHaveCount(0);
  await link.click();
  const target = page.frameLocator('iframe').getByText('Dot product variance');
  const panel = page.getByTestId('reader-panel');
  const height = () => panel.evaluate(el => el.clientHeight);
  await expect.poll(height).toBeCloseTo(422, -1);
  await expect(page.getByTestId('composer-input')).toBeInViewport({ratio: 1});
  await expect(link).toBeInViewport();
  await expect(target).toBeInViewport();
  const box = await target.boundingBox();
  const toolbar = await page.getByTestId('reader-navigation').boundingBox();
  expect(box!.y + box!.height).toBeLessThan(toolbar!.y);
  await page.mouse.move(170, 150);
  await page.mouse.wheel(0, 320);
  await expect.poll(height).toBeLessThan(100);
  await page.waitForTimeout(310);
  await page.mouse.wheel(0, -100);
  await expect(page.getByTestId('reader-preview')).toBeVisible();
  await expect.poll(height).toBeCloseTo(169, -1);
  await page.getByTestId('page-back').click();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(link).toBeInViewport();
  await link.click();
  await expect(target).toBeInViewport();
  await expect.poll(height).toBeCloseTo(422, -1);
  await expect(page.getByTestId('composer-input')).toBeInViewport({ratio: 1});
  await expect(link).toBeInViewport();
  expect(downloads).toBe(1);
});
