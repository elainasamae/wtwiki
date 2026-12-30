import { test, expect } from '@playwright/test';

test('tablet branch buttons keep their tap targets beside the battle modes', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 992 });
  await page.goto('/tree/');
  const buttons = page.locator('.branch-tabs > button');
  await expect(buttons).toHaveCount(5);
  for (const index of [0, 1, 2]) {
    await buttons.nth(index).click();
    await expect(buttons.nth(index)).toHaveAttribute('aria-pressed', 'true');
    expect(await buttons.evaluateAll(items => items.every(el => {
      const box = el.getBoundingClientRect();
      return box.width >= 34 && box.height >= 32 && box.left >= 0 && box.right <= innerWidth;
    }))).toBe(true);
  }
});

test('button zoom reaches 30%', async ({
  page,
}) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.goto('/tree/');
  await expect(page.locator('.vehicle-card').first()).toBeVisible();
  const smaller = page.getByRole('button', { name: '缩小科技树', exact: true });
  for (let step = 0; step < 7; step++) await smaller.click();
  await expect(page.locator('.zoom-controls span')).toHaveText('30%');
  await expect(smaller).toBeDisabled();
  await page.getByRole('button', { name: '重置缩放', exact: true }).click();
  await expect(page.locator('.zoom-controls span')).toHaveText('100%');
});
