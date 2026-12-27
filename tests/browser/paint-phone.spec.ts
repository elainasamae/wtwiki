import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, isMobile: true });

for (const [name, viewport] of [
  ['upright phone', { width: 390, height: 844 }],
  ['narrow phone', { width: 360, height: 640 }],
] as const)
  test(`the colours of the workshop fit a finger on a ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
    await page.goto('/paint/?vehicle=ussr_2s38');
    const colours = page.locator('#swatches button');
    await expect(colours).toHaveCount(14, { timeout: 60000 });
    const boxes = await colours.evaluateAll((all) =>
      all.map((button) => button.getBoundingClientRect()).map(({ width, height, top }) => ({ width, height, top })),
    );
    for (const { width, height } of boxes) {
      expect(width).toBeGreaterThanOrEqual(36);
      expect(height).toBeGreaterThanOrEqual(32);
    }
    expect(new Set(boxes.map(({ top }) => Math.round(top))).size).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    await colours.nth(8).tap();
    await expect(colours.nth(8)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#hex')).toHaveValue('#3F4A35');
  });
