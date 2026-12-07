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
  await expect(page.getByText(/按名称与路径查找/)).toHaveCount(0);

  await page.getByTestId('files-search-open').click();
  // 空关键词不请求、也不下结论；这里曾经直接显示「没有找到文件」。
  await expect(page.getByText(/按名称与路径查找/)).toBeVisible();
  await expect(page.getByText('没有找到文件')).toHaveCount(0);

  await page.getByTestId('files-search-input').fill('report');
  await expect(page.getByText(/按名称与路径查找/)).toHaveCount(0, {
    timeout: 8000,
  });
  // 去抖后确实发起查询：空工作区得到 0 个结果，而不是停在空闲提示。
  await expect(page.getByText('0 个结果')).toBeVisible({timeout: 8000});
  await expect(page.getByText('没有找到文件')).toBeVisible();

  await page.getByTestId('files-search-clear').click();
  await expect(page.getByText(/按名称与路径查找/)).toBeVisible();
  await expect(page.getByText('没有找到文件')).toHaveCount(0);
});

test('设置页模型菜单：遮罩与菜单项都可点按，选中项写回设置', async ({page}) => {
  await openDrawer(page);
  await page.getByTestId('drawer-settings').click();

  const row = page.getByTestId('settings-model');
  await expect(row).toContainText('deepseek-flash');

  await row.click();
  const dialogTitle = page.getByText('选择用于对话的模型');
  await expect(dialogTitle).toBeVisible();
  // 选中语义由 DialogButton.selected 渲染成 aria-selected。
  const selected = page.locator('[aria-selected="true"]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toContainText('deepseek-flash');

  // 点遮罩关闭：验证弹层容器没有被 pointer-events 挡住。
  await page.mouse.click(4, 4);
  await expect(dialogTitle).toHaveCount(0);

  await row.click();
  await expect(dialogTitle).toBeVisible();
  await page.getByText('取消', {exact: true}).click();
  await expect(dialogTitle).toHaveCount(0);

  await row.click();
  await expect(dialogTitle).toBeVisible();
  await page.getByText('deepseek-v4-pro', {exact: true}).click();
  await expect(dialogTitle).toHaveCount(0);
  await expect(row).toContainText('deepseek-v4-pro');
});
