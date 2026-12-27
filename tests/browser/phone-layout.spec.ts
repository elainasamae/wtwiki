import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const height = (selector: string) => async (page: import('@playwright/test').Page) => {
    const controls = page.locator(selector).filter({ visible: true });
    await expect(controls.first(), selector).toBeVisible();
    return controls.evaluateAll(all => Math.min(...all.map(e => e.getBoundingClientRect().height)));
  };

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
    for (const keys of ['.market-tabs button', '.market-kinds button', '.market-toolbar :is(select,input,.market-colors)', '.market-columns'])
      expect(await height(keys)(page), keys).toBeGreaterThanOrEqual(40);
  });

  test('the assistant leans in from the edge, clear of the keys, and one tap opens the chat', async ({ page }) => {
    const script = readFileSync(new URL('../../services/chat/widget.js', import.meta.url), 'utf8');
    await page.route('https://chat.wtwiki.pw/widget.js', (route) => route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: script }));
    const box = async () => (await page.locator('#wtwiki-chat .fab').boundingBox())!;
    for (const path of ['/tree/?country=usa&type=ground', '/market/']) {
      await page.goto(path);
      await expect(page.locator(path.startsWith('/tree') ? '.vehicle-card' : '.market-tabs').first()).toBeVisible();
      await page.addScriptTag({ url: 'https://chat.wtwiki.pw/widget.js' });
      const fab = page.locator('#wtwiki-chat .fab.mio-pinned');
      await expect(fab).toBeVisible();
      // No more than the width of a key, at the very edge.
      await expect.poll(async () => (await box()).width).toBeLessThanOrEqual(48);
      const { x, y, width, height } = await box();
      expect(Math.round(x + width)).toBe(390);
      const covered = await page.evaluate(([left, top, right, bottom]) =>
        [...document.querySelectorAll('button, a[href], input, select, label')].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width && r.height && e.checkVisibility() && r.right > left + 6 && r.left < right && r.bottom > top + 10 && r.top < bottom - 10;
        }).map((e) => e.className || e.textContent), [x, y, x + width, y + height]);
      expect(covered, path).toEqual([]);
    }
    await page.locator('#wtwiki-chat .fab').tap();
    await expect(page.locator('#wtwiki-chat .panel')).toBeVisible();
    // Esc works once the focus is in the chat.
    await expect(async () => {
      await page.keyboard.press('Escape');
      await expect(page.locator('#wtwiki-chat .fab.mio-pinned')).toBeVisible({ timeout: 500 });
    }).toPass();
    // A saved position still wins over the new automatic peek, including across breakpoints.
    await page.evaluate(() => localStorage.setItem('wtwiki-mio-v1-narrow', '[0.25,0.5]'));
    await page.setViewportSize({ width: 820, height: 900 });
    await expect(page.locator('#wtwiki-chat .fab')).not.toHaveClass(/mio-pinned/);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await box()).x).toBeLessThan(140);
    await expect(page.locator('#wtwiki-chat .fab')).not.toHaveClass(/mio-pinned/);
  });
});
