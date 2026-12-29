import { expect, test } from '@playwright/test';

const item = {
  id: '1',
  mission: '[Domination] Poland',
  startTime: 1700000000,
  duration: 60,
  mode: 'realistic',
  vehicleType: 'tank',
  url: 'https://warthunder.com/en/tournament/replay/1',
};
const score = {
  status: 'available',
  replayId: '1',
  kills: 2,
  deaths: 1,
  aiKills: 0,
  sortieVehicles: [{ id: 'ussr_t_35', name: 'T-35' }],
  sortieVehiclesComplete: true,
};
const result = {
  nickname: 'Driver',
  fetchedAt: '2026-10-05T09:00:00Z',
  items: [item],
  battlePerformances: [score],
};

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (r) => r.abort());
});

for (const issue of ['wrong player', 'invalid date', 'missing sortie', 'unrelated score']) {
  test(`replay rejects ${issue} and the same query can recover`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let first = true;
    await page.route('**/api/replays?**', (route) => {
      if (route.request().url().includes('history=1'))
        return route.fulfill({ json: { battles: [] } });
      if (!first) return route.fulfill({ json: result });
      first = false;
      const bad =
        issue === 'wrong player'
          ? { nickname: 'SomeoneElse' }
          : issue === 'invalid date'
            ? { items: [{ ...item, startTime: 1e20 }] }
            : issue === 'unrelated score'
              ? { battlePerformances: [score, { ...score, replayId: '2' }] }
              : { battlePerformances: [{ ...score, sortieVehicles: [null] }] };
      return route.fulfill({ json: { ...result, ...bad } });
    });
    await page.goto('/replays/?nickname=Driver');
    const search = page.getByRole('button', { name: '查询战绩', exact: true });
    // The nickname in the URL triggers the first request. A click here would retry it.
    await expect(page.locator('.replay-error')).toContainText('有效回放数据');
    await expect(page.locator('.replay-card')).toHaveCount(0);
    await expect(page).toHaveURL(/nickname=Driver/);
    await search.click();
    await expect(page.locator('.replay-card')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}

test('a malformed patch leaves the last good card visible', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/replays?**', (route) =>
    route.request().url().includes('history=1')
      ? route.fulfill({ json: { battles: [] } })
      : route.fulfill({
          contentType: 'application/x-ndjson',
          body: [
            { type: 'result', phase: 'stats', loaded: 1, total: 1, value: result },
            {
              type: 'patch',
              phase: 'details',
              loaded: 1,
              total: 1,
              item: { ...item, playerCountries: 'usa' },
            },
          ]
            .map((line) => JSON.stringify(line) + '\n')
            .join(''),
        }),
  );
  await page.goto('/replays/?nickname=Driver');
  await page.getByRole('button', { name: '查询战绩', exact: true }).click();
  await expect(page.locator('.replay-error')).toContainText('有效回放数据');
  await expect(page.locator('.replay-card')).toHaveCount(1);
  expect(errors).toEqual([]);
});

for (const scenario of ['mode', 'other player', 'broken row']) {
  test(`replay aggregate respects the submitted query with ${scenario} in history`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const prior = {
      ...score,
      startTime: item.startTime - 100,
      mode: 'realistic',
      vehicleType: 'tank',
    };
    const history = {
      nickname: scenario === 'other player' ? 'SomeoneElse' : 'Driver',
      battles:
        scenario === 'broken row'
          ? [null]
          : [
              { ...prior, replayId: '2' },
              { ...prior, replayId: '3', mode: 'arcade' },
              { ...prior, replayId: '4', vehicleType: 'aircraft' },
            ],
    };
    await page.route('**/api/replays?**', (route) =>
      route.fulfill({
        json: route.request().url().includes('history=1') ? history : result,
      }),
    );
    await page.goto('/replays/?nickname=Driver');
    const mode = page.getByLabel('战斗模式');
    await mode.selectOption('tank_realistic');
    const loaded = page.waitForResponse((r) => r.url().includes('history=1'));
    await page.getByRole('button', { name: '查询战绩', exact: true }).click();
    await loaded;
    await mode.selectOption('all');
    const summary = page.locator('.replay-aggregate-heading');
    await expect(summary).toContainText(`本站累计 ${scenario === 'mode' ? 2 : 1} 局`);
    await expect(summary).toContainText('陆战历史');
    await expect(page).toHaveURL(/mode=tank_realistic/);
    await page.evaluate(() => localStorage.removeItem('wt-replay-settings'));
    await page.reload();
    await expect(mode).toHaveValue('tank_realistic');
    expect(errors).toEqual([]);
  });
}

test('replay service diagnostics never expose internal paths in JSON or streaming failures', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  const error = 'ENOENT: /var/data/replays/private_index.json';
  let streamed = false;
  await page.route('**/api/replays?*', route => streamed
    ? route.fulfill({ contentType: 'application/x-ndjson', body: JSON.stringify({ type: 'error', error }) + '\n' })
    : route.fulfill({ status: 503, json: { error } }));
  await page.goto('/replays/?nickname=Driver');
  for (const stream of [false, true]) {
    streamed = stream;
    const response = page.waitForResponse('**/api/replays?*');
    await page.getByRole('button', { name: '查询回放', exact: true }).click();
    await response;
    await expect(page.locator('.replay-error')).toContainText('请稍后重试');
    await expect(page.locator('main')).not.toContainText(/ENOENT|private_index|\/var\//);
  }
});
