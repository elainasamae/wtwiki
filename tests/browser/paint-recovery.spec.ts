import { expect, test } from '@playwright/test';

test.use({
  viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
});

test('paint load errors hide asset details and allow touch retry on the requested vehicle', async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  let reads = 0;
  await page.route('**/shot/exterior/*.glb', route => {
    reads++;
    return reads === 1 ? route.fulfill({ status: 503 }) : route.continue();
  });
  await page.goto('/paint/?vehicle=ussr_2s38');
  const stage = page.locator('#stage');
  await expect(stage).toHaveAttribute('data-state', 'error', { timeout: 15000 });
  await expect(page.locator('#status')).not.toContainText(/Error|unavailable|\.glb|\.json|\/shot\//);
  const retry = stage.getByRole('button', { name: '重新加载' });
  await expect(retry).toBeVisible();
  expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await retry.tap();
  await expect(stage).toHaveAttribute('data-state', 'ready', { timeout: 35000 });
  await expect(page).toHaveURL(/vehicle=ussr_2s38/);
  expect(reads).toBe(2);
});
