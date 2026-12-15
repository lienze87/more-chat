import {expect, test} from 'playwright/test';

for (const reduced of [false, true]) {
  test(
    reduced
      ? '深色减少动态模式直接呈现回复'
      : '窄屏对话按帧显示分批到达的 Markdown，结束后保留完整正文',
    async ({page}) => {
      await page.emulateMedia({
        reducedMotion: reduced ? 'reduce' : 'no-preference',
        colorScheme: reduced ? 'dark' : 'light',
      });
      await page.setViewportSize({width: 390, height: 844});
      await page.addInitScript(() => {
        const original = window.fetch;
        window.fetch = async (input, options) => {
          const url = input instanceof Request ? input.url : String(input);
          if (!url.endsWith('/chat/completions'))
            return original(input, options);
          return new Response(
            new ReadableStream({
              start(controller) {
                const send = (content: string, done = false) => {
                  const choices = [
                    {
                      index: 0,
                      delta: {content},
                      finish_reason: done ? 'stop' : null,
                    },
                  ];
                  controller.enqueue(
                    new TextEncoder().encode(
                      'data: ' + JSON.stringify({choices}) + '\n\n',
                    ),
                  );
                  if (done) controller.close();
                };
                Object.assign(window, {send});
              },
            }),
            {headers: {'content-type': 'text/event-stream'}},
          );
        };
      });
      await page.route('**/models', route => route.fulfill({json: {data: []}}));
      await page.goto('/');
      const button = (id: string) => page.getByTestId(id);
      await button('open-drawer').click();
      await button('drawer-settings').click();
      await button('settings-category-api').click();
      await button('settings-api-key').fill('sk-test');
      await page.getByLabel('保存 API Key').click();
      await button('page-back').last().click();
      await button('page-back').click();
      await button('composer-input').fill('你好');
      await button('composer-send').click();
      await expect(button('stream-wait')).toBeVisible();
      const send = (content: string, done = false) =>
        page.evaluate(
          args =>
            (
              window as Window &
                typeof globalThis & {
                  send: (content: string, done: boolean) => void;
                }
            ).send(args.content, args.done),
          {content, done},
        );
      await send('**开头' + '连续文字'.repeat(40));
      await expect(button('stream-wait')).toHaveCount(0);
      await expect(page.locator('[aria-busy=true]').last()).toContainText(
        '开头',
      );
      if (reduced) {
        await expect(page.locator('[aria-busy=true]').last()).toContainText(
          '连续文字'.repeat(40),
        );
        await expect(page.locator('[style*="blur("]')).toHaveCount(0);
      } else {
        await expect(page.locator('[style*="blur("]').first()).toBeVisible();
      }
      await expect(button('composer-stop')).toBeVisible();
      await send(
        '**\n\n```js\nconst n = 3.14;\n```\n\n|列一|列二|\n|---|---|\n|值甲|值乙|\n\n[资料][doc]\n\n- 列表一\n\n- 列表二\n\n末段',
      );
      const code = page.getByText('const n = 3.14;', {exact: true});
      await expect(page.getByText('末段', {exact: true})).toBeVisible();
      await code.evaluate(element =>
        element.setAttribute('data-retained', 'yes'),
      );
      await send('继续写入。\n\n```txt\n第一行\n\n第二行\n```\n\n下一段');
      await expect(page.getByText('下一段', {exact: true})).toBeVisible();
      await expect(code).toHaveAttribute('data-retained', 'yes');
      await expect(page.getByText(/第一行\s+第二行/)).toBeVisible();
      await send('\n\n[doc]: https://example.org\n\n尾声', true);
      await expect(page.getByRole('link', {name: '资料'})).toBeVisible();
      await expect(page.getByText('尾声', {exact: true})).toBeVisible();
      await expect(
        page.getByText('const n = 3.14;', {exact: true}),
      ).toBeVisible();
      await expect(page.getByText('值乙', {exact: true})).toBeVisible();
      await expect(
        page.locator('[aria-live=polite]').filter({hasText: '回答已生成'}),
      ).toHaveCount(1);
      await expect(page.getByLabel('复制回答')).toBeVisible();
      await expect(page.locator('[style*="blur("]')).toHaveCount(0);
    },
  );
}
