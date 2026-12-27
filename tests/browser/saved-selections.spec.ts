import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  page.on('pageerror', (error) => {
    throw error;
  });
});

for (const path of ['/', '/tree/']) {
  test(`${path} ignores a saved array that coerces to a country code`, async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        'wt-settings',
        JSON.stringify({
          country: ['germany'],
          type: 'ground',
          mode: 'rb',
        }),
      ),
    );
    await page.goto(path);
    if (path === '/') {
      await expect(page.locator('.home-nations a[aria-current=true]')).toHaveAttribute(
        'href',
        '/tree/?country=usa&type=ground',
      );
      await page.locator('.home-branches a').first().click();
    }
    await expect(page.locator('.tree-canvas')).toBeVisible();
    await expect(page).toHaveURL(/country=usa/);
  });
}

test('one broken market name cannot take down the other home tiles', async ({ page }) => {
  const item = { id: 3, name: 'Valid', change24: 5, spark: [1, 2] };
  await page.route('**/api/market/items?*', (route) =>
    route.fulfill({
      json: {
        items: [
          { ...item, id: 1, name: { label: 'bad' } },
          { ...item, id: 2, spark: [1, 'bad'] },
          item,
        ],
      },
    }),
  );
  await page.goto('/');
  await expect(page.locator('.home-gainers li')).toHaveCount(1);
  await expect(page.locator('.home-gainers li a')).toHaveAttribute('href', '/market/?item=3');
  await expect(page.locator('.home-tree')).toBeVisible();
});

for (const key of ['period', 'country', 'kind']) {
  test(`market recovers from a stale ${key} without hiding or mislabelling quotes`, async ({
    page,
  }) => {
    await page.addInitScript(
      (key) => localStorage.setItem('wt-market-' + key, JSON.stringify('price')),
      key,
    );
    await page.route('**/api/market/overview', (route) =>
      route.fulfill({
        json: { status: { updating: false, lastRun: 1700000000 }, index: [] },
      }),
    );
    await page.route('**/api/market/items', (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: 7,
              name: 'Sample',
              hash: 'sample',
              appid: 1067,
              type: 'chest',
              firstSeen: 1700000000,
              price: 33,
              buyPrice: null,
              depth: 1,
              buyDepth: 0,
              change24: 5,
              change7d: null,
              spark: [null, 1],
              spark7: [],
            },
          ],
        },
      }),
    );
    await page.goto('/market/');
    await expect(page.locator('.market-open')).toHaveText('Sample');
    await expect(page.locator('.market-badge')).toContainText(/\+5(?:\.0+)?%/);
    await expect(page.getByLabel('涨跌幅周期')).toHaveValue('change24');
    await expect(page.getByLabel('国家', { exact: true })).toHaveValue('all');
  });
}

test('a shared map address follows the visible map when leaving a replay', async ({ page }) => {
  await page.route('**/api/replays/track?*', (route) =>
    route.fulfill({
      contentType: 'application/x-ndjson',
      body:
        JSON.stringify({
          result: {
            replayId: '111',
            mission: 'poland_dom',
            durationMs: 2000,
            battleKind: 'ground',
            players: [{ name: 'Driver', slot: 1, lives: [] }],
          },
        }) + '\n',
    }),
  );
  await page.goto('/map/?map=poland&replay=111');
  await expect(page.getByLabel('选择玩家')).toBeVisible();
  await expect(page).toHaveURL(/player=Driver/);
  await page.getByRole('button', { name: /富尔达/ }).click();
  const back = page.getByRole('button', { name: '切换到回放的地图和模式' });
  await expect(back).toBeVisible();
  await expect(page).not.toHaveURL(/replay=|player=/);
  await back.click();
  await expect(page).toHaveURL(/replay=111&player=Driver/);
  await page.getByRole('button', { name: /富尔达/ }).click();
  await expect(back).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: '富尔达' })).toBeVisible();
});
