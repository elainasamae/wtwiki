import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
});

test('both replay buttons answer an empty nickname on the page', async ({ page }) => {
  await page.goto('/replays/');
  const field = page.getByRole('combobox', { name: '玩家昵称' });
  for (const name of ['查询回放', '查询战绩']) {
    await page.reload();
    await field.fill('');
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: '请输入完整玩家昵称' })).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
  }
  // With native validation on, submitting would stop at the bubble of the browser.
  expect(await page.locator('form.replay-search').evaluate((form: HTMLFormElement) => form.noValidate)).toBe(true);
});
