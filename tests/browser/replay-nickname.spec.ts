import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
});

for (const viewport of [{ width: 1440, height: 960 }, { width: 1100, height: 800 }, { width: 390, height: 664 }])
  test(`both replay buttons answer an empty nickname beside the field at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/replays/');
    const field = page.getByRole('combobox', { name: '玩家昵称', exact: true });
    const mode = page.getByLabel('战斗模式');
    for (const name of ['查询回放', '查询战绩']) {
      await page.reload();
      await field.fill('');
      const beside = (await mode.boundingBox())!.y - (await field.boundingBox())!.y;
      await page.getByRole('button', { name, exact: true }).click();
      const message = page.getByRole('alert').filter({ hasText: '请输入完整玩家昵称' });
      await expect(message).toBeInViewport({ ratio: 1 });
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(field).toHaveAccessibleDescription(/请输入完整玩家昵称/);
      const [text, box] = [(await message.boundingBox())!, (await field.boundingBox())!];
      expect(text.y - (box.y + box.height)).toBeGreaterThanOrEqual(0);
      expect(text.y - (box.y + box.height)).toBeLessThanOrEqual(12);
      // The fields in the same row do not move.
      if (viewport.width > 800) expect((await mode.boundingBox())!.y - box.y).toBeCloseTo(beside, 0);
      await field.fill('Player');
      await expect(message).toHaveCount(0);
    }
    // With native validation on, submitting would stop at the bubble of the browser.
    expect(await page.locator('form.replay-search').evaluate((form: HTMLFormElement) => form.noValidate)).toBe(true);
  });

test('a vehicle that cannot be searched for is named beside its field on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/replays/');
  await page.getByRole('combobox', { name: '玩家昵称', exact: true }).fill('Player');
  const vehicle = page.getByRole('combobox', { name: '按载具筛选' });
  await vehicle.fill('---');
  await page.getByRole('button', { name: '查询战绩', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '载具名称请输入' })).toBeInViewport({ ratio: 1 });
  await expect(vehicle).toBeFocused();
  await expect(vehicle).toHaveAccessibleDescription(/载具名称请输入/);
});
