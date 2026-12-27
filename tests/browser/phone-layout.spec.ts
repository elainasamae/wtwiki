import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const height = (selector: string) => (page: import('@playwright/test').Page) =>
    page.locator(selector).evaluateAll((all) => Math.min(...all.filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect().height)));

  test('the tree shows that flags and cards go on, and its keys fit a finger', async ({ page }) => {
    await page.goto('/tree/?country=usa&type=ground');
    await expect(page.locator('.vehicle-card').first()).toBeVisible();
    for (const [row, arrow] of [['.flag-list', '.flag-more'], ['.tree-viewport', '.tree-more']]) {
      await expect(page.locator(row)).toHaveAttribute('data-more', /end/);
      await expect(page.locator(arrow)).toBeVisible();
      await page.locator(row).evaluate((e) => e.scrollTo(e.scrollWidth, 0));
      await expect(page.locator(row)).toHaveAttribute('data-more', 'start');
      await expect(page.locator(arrow)).toBeHidden();
    }
    for (const keys of ['.mode-tabs button', '.branch-tabs button', '.zoom-controls button', '.plan-actions button'])
      expect(await height(keys)(page), keys).toBeGreaterThanOrEqual(40);
    // All modes and branches fit; the page itself does not scroll sideways.
    for (const row of ['.mode-tabs', '.branch-tabs', 'html'])
      expect(await page.locator(row).evaluate((e) => e.scrollWidth - e.clientWidth), row).toBeLessThanOrEqual(0);
  });

  test('the market keys fit a finger', async ({ page }) => {
    await page.goto('/market/');
    for (const keys of ['.market-tabs button', '.market-kinds button', '.market-toolbar :is(select,input,.market-colors)'])
      expect(await height(keys)(page), keys).toBeGreaterThanOrEqual(40);
  });
});
