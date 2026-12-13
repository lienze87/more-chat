import {expect, test} from 'playwright/test';

/**
 * Web 交互验证：跑在 `pnpm export:web` 的静态产物上。
 *
 * 覆盖两类只靠 Jest 看不到的问题：
 * 1. 文件页搜索的空关键词状态（视图模型决定展示什么）；
 * 2. 应用内弹层的可点击性（Web 端 Modal / Portal 的 pointer-events）。
 *
 * 注意：`DialogHost` 把卡片包在 `aria-hidden` 的 Pressable 里，弹层内容不在
 * 无障碍树中，因此这里用文本与 DOM 属性断言，不用 role 查询。
 */

async function openDrawer(page: import('playwright/test').Page) {
  await page.goto('/');
  const menu = page.getByTestId('open-drawer');
  await expect(menu).toBeVisible();
  await menu.click();
}

test('文件页搜索：空关键词显示输入提示，输入后才进入搜索', async ({page}) => {
  await openDrawer(page);
  await page.getByTestId('drawer-files').click();

  await expect(page.getByTestId('files-search-open')).toBeVisible();
  await expect(page.getByText(/按文件名、技能名或论文名查找/)).toHaveCount(0);

  await page.getByTestId('files-search-open').click();
  // 空关键词不请求、也不下结论；这里曾经直接显示「没有找到文件」。
  await expect(page.getByText(/按文件名、技能名或论文名查找/)).toBeVisible();
  await expect(page.getByText('没有找到文件')).toHaveCount(0);

  await page.getByTestId('files-search-input').fill('report');
  await expect(page.getByText(/按文件名、技能名或论文名查找/)).toHaveCount(0, {
    timeout: 8000,
  });
  // 去抖后确实发起查询：空工作区得到 0 个结果，而不是停在空闲提示。
  await expect(page.getByText('0 个结果')).toBeVisible({timeout: 8000});
  await expect(page.getByText('没有找到文件')).toBeVisible();

  await page.getByTestId('files-search-clear').click();
  await expect(page.getByText(/按文件名、技能名或论文名查找/)).toBeVisible();
  await expect(page.getByText('没有找到文件')).toHaveCount(0);
});

test('设置页模型选择：内联单选列表写回设置，自定义名称可保存', async ({
  page,
}) => {
  // 模型列表来自 GET /models，这里用假响应，避免测试依赖真实网络与额度。
  await page.route('**/models', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        object: 'list',
        data: [{id: 'deepseek-flash'}, {id: 'deepseek-v4-pro'}],
      }),
    }),
  );

  await openDrawer(page);
  await page.getByTestId('drawer-settings').click();
  await page.getByTestId('settings-category-api').click();

  // 没有 API Key 时不会请求接口；先保存一个假 Key 让列表能拉到。
  await page.getByTestId('settings-api-key').fill('sk-test');
  await page.getByLabel('保存 API Key').click();

  const row = page.getByTestId('settings-model');
  await expect(row).toContainText('deepseek-flash');

  await row.click();
  // 选择器改成页面内展开，不再弹对话框。
  await expect(page.getByText('选择用于对话的模型')).toHaveCount(0);
  const flash = page.getByRole('radio', {name: 'deepseek-flash'});
  const pro = page.getByRole('radio', {name: 'deepseek-v4-pro'});
  await expect(flash).toBeVisible();
  await expect(flash).toHaveAttribute('aria-checked', 'true');

  await pro.click();
  await expect(pro).toHaveAttribute('aria-checked', 'true');
  await expect(flash).toHaveAttribute('aria-checked', 'false');
  await expect(row).toContainText('deepseek-v4-pro');

  await page.getByTestId('settings-model-custom').fill('my-model');
  await page.getByRole('button', {name: '保存', exact: true}).click();
  await expect(row).toContainText('my-model');
  await expect(page.getByRole('radio', {name: 'my-model'})).toBeVisible();

  await row.click();
  await expect(page.getByRole('radio', {name: 'my-model'})).toHaveCount(0);
});

test('设置首页按分类进入详情，逐级返回不丢失导航', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openDrawer(page);
  await page.getByTestId('drawer-settings').click();
  await expect(page.getByTestId('settings-api-key')).toHaveCount(0);
  for (const [category, field] of Object.entries({
    api: 'DeepSeek API Key',
    capabilities: '读取网页',
    profile: '所在地',
    instructions: '附加内容',
    appearance: '主题',
    reader: '行内批注',
    data: '恢复默认设置',
    about: '数据存储',
  })) {
    await page.getByTestId('settings-category-' + category).click();
    await expect(page.getByText(field, {exact: true})).toBeVisible();
    await page.getByTestId('page-back').last().click();
    await expect(page.getByTestId('settings-category-api')).toBeVisible();
  }
  await page.getByTestId('page-back').click();
  await expect(page.getByTestId('new-conversation')).toBeVisible();
});
