import {expect, test} from 'playwright/test';

test('选文解析、独立显示、批量暂停后刷新并仅请求缺失段落', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('https://arxiv.org/html/**', route =>
    route.fulfill({
      contentType: 'text/html',
      headers: {'access-control-allow-origin': '*'},
      body: '<article><h1>Paper</h1><h2>Intro</h2><p>Alpha</p><p>Beta</p><h2>Intro</h2><p>Gamma</p></article>',
    }),
  );
  await page.route('**/models', route => route.fulfill({json: {data: []}}));
  let question = '';
  let chatRequests = 0;
  const inputs: string[][] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route('**/chat/completions', async route => {
    const {messages} = route.request().postDataJSON();
    if (messages.length > 2) {
      const first = ++chatRequests === 1;
      if (first) question = messages.at(-1).content;
      const delta = first
        ? {
            tool_calls: [
              {
                index: 0,
                id: 'task',
                type: 'function',
                function: {
                  name: 'reader',
                  arguments: JSON.stringify({
                    op: 'start_task',
                    scope: 'section',
                    content_kind: 'explanation',
                    ref: 'b1',
                  }),
                },
              },
            ],
          }
        : {content: '已提供处理计划'};
      return route.fulfill({
        contentType: 'text/event-stream',
        body:
          'data: ' +
          JSON.stringify({
            choices: [
              {index: 0, delta, finish_reason: first ? 'tool_calls' : 'stop'},
            ],
          }) +
          '\n\ndata: [DONE]\n\n',
      });
    }
    const {items} = JSON.parse(messages[1].content) as {
      items: {id: string; text: string}[];
    };
    inputs.push(items.map(item => item.text));
    if (inputs.length === 3) await gate;
    const content = JSON.stringify({
      items: items.map(item => ({
        id: item.id,
        text: '解析<em>' + item.id + '</em> $x^2$',
      })),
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
  const click = (text: string) => page.getByText(text, {exact: true}).click();
  async function menu() {
    await page.getByTestId('reader-display').click();
    await click('解析与总结');
  }
  async function configure() {
    await page.getByTestId('open-drawer').click();
    await page.getByTestId('drawer-settings').click();
    await page.getByTestId('settings-category-api').click();
    await page.getByTestId('settings-api-key').fill('sk-test');
    await page.getByLabel('保存 API Key').click();
    await page.getByTestId('page-back').last().click();
    await page.getByTestId('page-back').click();
  }
  await page.goto('/');
  await configure();
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-library').click();
  await page.getByTestId('library-import').click();
  await page.getByPlaceholder('论文链接或编号').fill('1706.03762v7');
  await click('打开');
  const frame = page.frameLocator('iframe');
  const notes = frame.locator('[data-analysis="explanation"]');
  await frame
    .getByText('Alpha')
    .evaluate(el => el.ownerDocument.getSelection()!.selectAllChildren(el));
  await expect(page.getByTestId('reader-翻译')).toBeAttached();
  await page.getByTestId('reader-analysis').click();
  await click('开始处理');
  await expect(notes).toContainText('解析<em>b2</em>');
  await expect(notes.locator('em')).toHaveCount(0);
  await expect(page.getByText('开始处理', {exact: true})).toBeHidden();
  await expect(notes.locator('math msup')).toHaveCount(1);
  const ask = notes.getByText('追问');
  const toolbar = page.getByTestId('reader-toolbar');
  await expect
    .poll(async () => {
      const box = await ask.boundingBox();
      return (
        !!box &&
        box.y >= 0 &&
        box.y + box.height <= (await toolbar.boundingBox())!.y
      );
    })
    .toBe(true);
  const center = await ask.boundingBox();
  expect(
    await page.evaluate(
      box =>
        document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
          ?.tagName,
      center!,
    ),
  ).toBe('IFRAME');
  await page.mouse.click(
    center!.x + center!.width / 2,
    center!.y + center!.height / 2,
  );
  await expect(page.getByTestId('reader-提问')).toContainText('AI 解析');
  await frame.getByText('Alpha').evaluate(el => {
    const selection = el.ownerDocument.getSelection()!;
    selection.removeAllRanges();
    selection.selectAllChildren(el);
    el.ownerDocument.dispatchEvent(new Event('selectionchange'));
  });
  expect(chatRequests).toBe(0);
  await expect(page.getByTestId('reader-提问')).toContainText('AI 解析');
  await page.getByTestId('reader-panel-handle').click();
  await page.getByLabel('移除选文').click();
  await expect(page.getByTestId('reader-提问')).toBeHidden();
  await expect
    .poll(() =>
      frame
        .getByText('Alpha')
        .evaluate(el => el.ownerDocument.getSelection()!.rangeCount),
    )
    .toBe(0);
  await frame
    .getByText('Alpha')
    .evaluate(el => el.ownerDocument.getSelection()!.selectAllChildren(el));
  await expect(page.getByTestId('reader-提问')).toContainText('Alpha');
  await expect(page.getByTestId('reader-提问')).not.toContainText('AI 解析');
  await page.getByLabel('移除选文').click();
  await menu();
  await click('批量处理');
  await click('分段解析全文');
  await expect(page.getByText(/复用 1 项/)).toBeVisible();
  await click('开始处理');
  await expect.poll(() => inputs.length).toBe(3);
  await menu();
  await page.getByText(/暂停处理/).click();
  await expect(page.getByTestId('reader-display')).toContainText('待继续');
  release();
  await page.reload();
  await configure();
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-library').click();
  await click('Paper');
  await expect(notes).toHaveCount(2);
  await menu();
  await page.getByText(/待继续 · 全文/).click();
  await click('继续处理');
  await expect(notes).toHaveCount(3);
  expect(inputs).toEqual([['Alpha'], ['Beta'], ['Gamma'], ['Gamma']]);
  await menu();
  await click('批量处理');
  await click('逐章总结');
  await click('开始处理');
  await expect(frame.locator('h2 + [data-analysis="summary"]')).toHaveCount(2);
  await menu();
  await click('AI 解析 · 展开');
  await click('隐藏 AI 解析');
  await expect(notes.first()).toBeHidden();
  await expect(
    frame.locator('[data-analysis="summary"]').first(),
  ).toBeVisible();
  await expect(frame.locator('p')).toHaveText(['Alpha', 'Beta', 'Gamma']);

  await frame
    .locator('[data-analysis="summary"]')
    .first()
    .getByText('追问')
    .click();
  await expect(page.getByTestId('reader-提问')).toContainText('章节总结');
  await frame
    .locator('h2')
    .first()
    .evaluate(el => {
      const s = el.ownerDocument.getSelection()!;
      s.setBaseAndExtent(el, 0, el.ownerDocument.querySelectorAll('p')[1], 1);
      el.ownerDocument.dispatchEvent(new Event('selectionchange'));
    });
  await expect(page.getByTestId('reader-提问')).toContainText('章节总结');
  expect(chatRequests).toBe(0);
  await page.getByTestId('composer-input').fill('请解析本节');
  await page.getByTestId('composer-send').click();
  await expect(page.getByTestId('analysis-proposal')).toBeVisible();
  expect(question).toContain('Alpha');
  expect(question).toContain('解析');
  expect(question).toContain('"kind":"summary"');
  expect(inputs).toHaveLength(6);
  await expect(page.getByText('已提供处理计划')).toBeAttached();
  await page.reload();
  await page.getByTestId('open-drawer').click();
  await page
    .getByText(/请解析本节/)
    .first()
    .click();
  await expect(page.getByTestId('analysis-proposal')).toBeAttached();
  expect(chatRequests).toBe(2);
  expect(inputs).toHaveLength(6);
});
