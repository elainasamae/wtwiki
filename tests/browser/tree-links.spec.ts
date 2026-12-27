import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
});

test('a tree link to an unknown vehicle says so, one without its tree finds the vehicle', async ({ page }) => {
  const notice = page.getByRole('status').filter({ hasText: '没有找到链接里的载具，已打开科技树。' });
  for (const query of ['vehicle=nonexistent_xyz_999', 'country=germany&type=ground&vehicle=nonexistent_xyz_999']) {
    await page.goto(`/tree/?${query}`);
    await expect(notice).toBeVisible();
    await expect(page.locator('.vehicle-card').first()).toBeVisible();
  }
  await notice.getByRole('button', { name: '关闭' }).click();
  await expect(notice).toHaveCount(0);
  await page.goto('/tree/?country=atlantis&type=ground');
  await expect(page.getByRole('status').filter({ hasText: '没有找到链接里的国家或兵种' })).toBeVisible();
  // The vehicle exists: no country, or the wrong one, is no reason to turn the visitor away.
  for (const query of ['vehicle=germ_leopard_2a6', 'country=usa&type=ground&vehicle=germ_leopard_2a6']) {
    await page.goto(`/tree/?${query}`);
    await expect(page.getByRole('dialog').getByRole('heading', { name: '豹 2A6' })).toBeVisible();
    await expect(page).toHaveURL(/country=germany&type=ground.*vehicle=germ_leopard_2a6/);
    await expect(notice).toHaveCount(0);
  }
});
