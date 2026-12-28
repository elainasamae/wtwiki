import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
});

test('the details of a vehicle give the focus back to its card, however they are closed', async ({ page }) => {
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
  await page.goto('/tree/?country=usa&type=ground');
  const open = page.locator('.vehicle-card .card-info').nth(12);
  const dialog = page.getByRole('dialog');
  const ways = {
    escape: () => page.keyboard.press('Escape'),
    button: () => page.getByRole('button', { name: '关闭载具详情' }).click(),
    back: () => page.goBack(),
  };
  for (const [way, close] of Object.entries(ways)) {
    await open.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await close();
    await expect(dialog, way).toHaveCount(0);
    await expect(open, way).toBeFocused();
  }
});

test('the question before an account is deleted gives the focus back when it is declined', async ({ page }) => {
  const user = (id: string, username: string, role: string) => ({ id, username, role, createdAt: '2026-12-01 10:00:00' });
  const admin = user('1', 'admin', 'admin'), member = user('2', 'member_two', 'member');
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: admin } }));
  await page.route('**/api/accounts/users?*', (route) => route.fulfill({ json: { users: [admin, member], total: 2, page: 1 } }));
  await page.goto('/account/');
  const open = page.locator('.account-user-row').filter({ hasText: 'member_two' }).getByRole('button', { name: '删除用户' });
  const dialog = page.getByRole('dialog');
  for (const close of [() => page.keyboard.press('Escape'), () => dialog.getByRole('button', { name: '取消' }).click()]) {
    await open.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await close();
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
  }
});
