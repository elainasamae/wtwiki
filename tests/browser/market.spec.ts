import { expect, test } from '@playwright/test';

const now = Math.floor(Date.now() / 1000);
const spark = (from: number, to: number) => Array.from({ length: 48 }, (_, i) => from + ((to - from) * i) / 47);
const item = (
  id: number,
  name: string,
  price: number | null,
  change24: number | null,
  type: string | null = null,
  country: string | null = null,
  vehicleType: string | null = null,
) => ({
  id,
  name,
  hash: `item_${id}`,
  color: 'd2413a',
  icon: null,
  firstSeen: now - 3 * 86400,
  price,
  buyPrice: price === null ? null : price * 0.8,
  depth: 5,
  buyDepth: 2,
  change24,
  change7d: change24 === null ? null : change24 * 2,
  spark: spark(1, 2),
  spark7: spark(2, 1).slice(0, 43),
  type,
  country,
  vehicleType,
});
const overview = {
  game: { appid: 1067, name: 'War Thunder' },
  status: { updating: true, lastRun: now - 120, nextRun: now + 780, items: 3 },
  index: [
    { ts: now - 2 * 86400, idx: 1000, items: 3, up: 0, down: 0, flat: 3 },
    { ts: now - 86400, idx: 1010, items: 3, up: 2, down: 1, flat: 0 },
    { ts: now - 120, idx: 1030.3, items: 3, up: 2, down: 1, flat: 0 },
  ],
};
const items = {
  generated: now,
  firstRun: now - 2 * 86400,
  items: [
    item(1, '虎式坦克涂装', 12.5, 10, 'skin', 'germany', 'tank'),
    item(2, '黄金箱', 3, -20, 'chest'),
    item(3, '稀有贴花', null, null, 'decal', 'usa'),
    item(4, 'F-16XL（美国）', 38, null, 'aircraft', 'usa'),
    item(5, 'F-16A 涂装', 1.2, null, 'skin', 'usa', 'aircraft'),
  ],
};
const candles = Array.from({ length: 30 }, (_, i) => ({
  time: Math.floor((now - (30 - i) * 3600) / 3600) * 3600,
  open: 10 + i * 0.1,
  high: 10.5 + i * 0.1,
  low: 9.8 + i * 0.1,
  close: 10.2 + i * 0.1,
  buy: 9 + i * 0.1,
  depth: 5,
  buyDepth: 2,
}));

test('market quotes rank by change, keep favourites and open a price chart', async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
  await page.route('**/api/market/overview', (route) => route.fulfill({ json: overview }));
  await page.route('**/api/market/items', (route) => route.fulfill({ json: items }));
  await page.route('**/api/market/icon?*', (route) =>
    // The page takes a picture of a single pixel for a missing one.
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64"/></svg>' }),
  );
  await page.route('**/api/market/item?*', (route) =>
    route.fulfill({ json: { item: { id: 1, name: '虎式坦克涂装', hash: 'item_1', appid: 1067, icon: null, firstSeen: now }, ticks: 30, candles } }),
  );
  await page.goto('/market/');
  await expect(page.getByRole('heading', { name: '市场行情', level: 1 })).toBeVisible();
  await expect(page.locator('.market-index strong')).toHaveText('1030.30');
  await expect(page.locator('.market-name')).toHaveText(['虎式坦克涂装', '黄金箱', '稀有贴花', 'F-16XL（美国）', 'F-16A 涂装']);
  await expect(page.locator('.market-name .market-thumb img').first()).toBeVisible();
  await page.getByRole('button', { name: '跌幅榜' }).click();
  await expect(page.locator('.market-name')).toHaveText(['黄金箱']);
  await page.getByRole('button', { name: '全部', exact: true }).click();
  await page.getByRole('button', { name: '加入自选' }).first().click();
  await page.getByRole('button', { name: '自选 ★' }).click();
  await expect(page.locator('.market-name')).toHaveText(['虎式坦克涂装']);
  await page.reload();
  await page.getByRole('button', { name: '自选 ★' }).click();
  await expect(page.locator('.market-name')).toHaveText(['虎式坦克涂装'], { timeout: 10000 });
  await page.locator('.market-table tbody tr').first().click();
  await expect(page).toHaveURL(/[?&]item=1/);
  await expect(page.getByRole('heading', { name: '虎式坦克涂装', level: 2 })).toBeVisible();
  await expect(page.locator('.market-price-chart canvas').first()).toBeVisible();
  await expect(page.getByRole('link', { name: '在官方市场打开 ↗' })).toHaveAttribute('href', 'https://trade.gaijin.net/market/1067/item_1');
  await page.getByRole('button', { name: '红涨绿跌' }).click();
  await expect(page.locator('.market-page')).toHaveClass(/green-up/);
  await page.screenshot({ path: 'artifacts/market/market-desktop.png', fullPage: true });
});

test('market items filter by kind, the vehicle a skin is for, and nation', async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
  await page.route('**/api/market/overview', (route) => route.fulfill({ json: overview }));
  await page.route('**/api/market/items', (route) => route.fulfill({ json: items }));
  await page.route('**/api/market/icon?*', (route) => route.abort());
  await page.goto('/market/');
  const kinds = page.getByRole('group', { name: '商品类型' });
  const names = page.locator('.market-name');
  await expect(kinds.getByRole('button')).toHaveText(['全部5', '载具1', '涂装2', '贴花1', '箱子1']);
  await kinds.getByRole('button', { name: /^涂装/ }).click();
  await expect(names).toHaveText(['虎式坦克涂装', 'F-16A 涂装']);
  // Skins split by the vehicle they are for.
  const branches = page.getByRole('group', { name: '载具类型' });
  await expect(branches.getByRole('button')).toHaveText(['全部', '陆战1', '空战1']);
  await branches.getByRole('button', { name: /^空战/ }).click();
  await expect(names).toHaveText(['F-16A 涂装']);
  await branches.getByRole('button', { name: '全部', exact: true }).click();
  await page.getByRole('combobox', { name: '国家' }).selectOption('germany');
  await expect(names).toHaveText(['虎式坦克涂装']);
  // The choice stays after a reload; one vehicle branch only shows no branch row.
  await page.reload();
  await expect(names).toHaveText(['虎式坦克涂装']);
  await page.getByRole('combobox', { name: '国家' }).selectOption('all');
  await kinds.getByRole('button', { name: /^载具/ }).click();
  await expect(names).toHaveText(['F-16XL（美国）']);
  await expect(page.getByRole('group', { name: '载具类型' })).toHaveCount(0);
  await kinds.getByRole('button', { name: /^全部/ }).click();
  await expect(names).toHaveCount(5);
});

test('a saved market filter stays visible at zero when its listings disappear', async ({ page }) => {
  await quotes(page);
  await page.goto('/market/');
  const kinds = page.getByRole('group', { name: '商品类型' });
  const branches = page.getByRole('group', { name: '载具类型' });
  await kinds.getByRole('button', { name: /^涂装/ }).click();
  await branches.getByRole('button', { name: /^空战/ }).click();
  await expect(page.locator('.market-name')).toHaveText(['F-16A 涂装']);

  let remaining = items.items.filter(it => it.id !== 5);
  await page.route('**/api/market/items', route => route.fulfill({ json: { ...items, items: remaining } }));
  await page.reload();
  await expect(branches.locator('[aria-pressed=true]')).toHaveText('空战0');
  await expect(page.getByText('没有符合条件的商品。')).toBeVisible();
  await branches.getByRole('button', { name: '全部', exact: true }).click();
  await expect(page.locator('.market-name')).toHaveText(['虎式坦克涂装']);

  remaining = remaining.filter(it => it.type !== 'skin');
  await page.reload();
  await expect(kinds.locator('[aria-pressed=true]')).toHaveText('涂装0');
  await kinds.getByRole('button', { name: /^全部/ }).click();
  await expect(page.locator('.market-name')).toHaveCount(3);
});

async function quotes(page: import('@playwright/test').Page, list: object = items) {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
  await page.route('**/api/market/overview', (route) => route.fulfill({ json: overview }));
  await page.route('**/api/market/items', (route) => route.fulfill({ json: list }));
  await page.route('**/api/market/icon?*', (route) => route.abort());
  await page.route('**/api/market/item?*', (route) => {
    const id = Number(new URL(route.request().url()).searchParams.get('id'));
    const found = items.items.find((entry) => entry.id === id);
    return found
      ? route.fulfill({ json: { item: { id, name: found.name, hash: found.hash, appid: 1067, icon: null, firstSeen: now }, ticks: 30, candles } })
      : route.fulfill({ status: 404, json: { error: '没有找到这件商品。' } });
  });
}

for (const failing of ['overview', 'items', '{overview,items}'])
  test(`a failed ${failing} request leaves only the error and its retry`, async ({ page }) => {
    let broken = true;
    await quotes(page);
    await page.route(`**/api/market/${failing}`, (route) =>
      broken ? route.fulfill({ status: 500, json: {} }) : route.fallback(),
    );
    await page.goto('/market/');
    const alert = page.getByRole('alert').filter({ hasText: '行情数据加载失败，请稍后再试。' });
    await expect(alert).toBeVisible();
    await expect(page.getByText('正在加载行情…')).toHaveCount(0);
    await expect(page.getByText('加载中…')).toHaveCount(0);
    broken = false;
    await alert.getByRole('button', { name: '重新加载' }).click();
    await expect(alert).toHaveCount(0);
    await expect(page.locator('.market-name')).toHaveCount(5);
  });

test('a failed item list enables retry even while the overview is stalled', async ({ page }) => {
  await quotes(page);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/market/overview', async route => { await wait; await route.abort(); }, { times: 1 });
  await page.route('**/api/market/items', route => route.fulfill({ status: 500 }), { times: 1 });
  try {
    await page.goto('/market/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('alert').filter({ hasText: '行情数据加载失败' })).toBeVisible();
  } finally {
    release();
  }
  await page.getByRole('button', { name: '重新加载' }).click();
  await expect(page.locator('.market-name')).toHaveCount(5);
});

test('the search finds skins by the Chinese vehicle name and survives a reload', async ({ page }) => {
  await quotes(page, { ...items, items: [...items.items, item(6, "Leopard 2A6 '100' National Training Center", 4, 1, 'skin', 'germany', 'tank')] });
  await page.goto('/market/');
  const names = page.locator('.market-name'), search = page.getByRole('searchbox', { name: '搜索商品' });
  await expect(names).toHaveCount(6);
  for (const query of ['豹2A6', '豹 2A6']) {
    await search.fill(query);
    await expect(names).toHaveText(["Leopard 2A6 '100' National Training Center"]);
  }
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === '豹 2A6');
  await page.reload();
  await expect(search).toHaveValue('豹 2A6');
  await expect(names).toHaveCount(1);
  // The address of an item is only about the item; back in the list the search is there again.
  await search.fill('虎式');
  await expect(names).toHaveText(['虎式坦克涂装']);
  await names.first().click();
  await expect(page).toHaveURL(/\/market\/\?item=1$/);
  await page.reload();
  await expect(search).toHaveValue('虎式');
  await page.goBack();
  await expect(page).toHaveURL(/\/market\/\?q=/);
  await expect(search).toHaveValue('虎式');
  await search.fill('');
  await expect(page).toHaveURL(/\/market\/$/);
  await page.reload();
  await expect(names).toHaveCount(6);
  await expect(search).toHaveValue('');
});

test('a link to an unknown item says so and opens the list', async ({ page }) => {
  await quotes(page);
  const notice = page.getByRole('status').filter({ hasText: '没有找到链接里的商品，已打开商品列表。' });
  for (const id of ['99999999', 'abc', '', '0x2', '1e0']) {
    await page.goto(`/market/?item=${id}`);
    await expect(notice).toBeVisible();
    await expect(page.locator('.market-name')).toHaveCount(5);
    await expect(page).toHaveURL(/\/market\/$/);
  }
  await page.goto('/market/?item=99999999');
  await expect(notice).toBeVisible();
  await expect(page).toHaveURL(/\/market\/$/);
  await notice.getByRole('button', { name: '关闭' }).click();
  await expect(notice).toHaveCount(0);
  await page.goto('/market/?item=2');
  await expect(page.getByRole('heading', { name: '黄金箱', level: 2 })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('a shared search survives an invalid item and a quick trip through detail', async ({ page }) => {
  await quotes(page);
  await page.goto('/market/?item=abc&q=F-16#list');
  await expect(page.locator('.market-notice')).toBeVisible();
  await expect(page).toHaveURL(/\/market\/\?q=F-16#list$/);
  await expect(page.locator('.market-name')).toHaveCount(2);
  await page.getByRole('searchbox').fill('F-16A');
  await page.locator('.market-name').first().click();
  await expect(page).toHaveURL(/\?item=5#list$/);
  await page.goBack();
  expect(new URL(page.url()).searchParams.get('q')).toBe('F-16A');
  await page.reload();
  await expect(page.locator('.market-name')).toHaveText(['F-16A 涂装']);
});

test('market rejects an incomplete index row and retries without a render failure', async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  let healthy = false;
  await page.route('**/api/market/overview', route => route.fulfill({
    json: healthy ? overview : { ...overview, index: [{ ts: now, idx: 1000 }] },
  }));
  await page.route('**/api/market/items', route => route.fulfill({ json: items }));
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/market/');
  const alert = page.locator('.market-page [role=alert]');
  await expect(alert).toContainText('行情数据加载失败');
  healthy = true;
  await alert.getByRole('button', { name: '重新加载' }).click();
  await expect(page.locator('.market-index strong')).toHaveText('1030.30');
  expect(errors).toEqual([]);
});

test('linked market chart requests one history after resolving the listing and none for missing items', async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.route('**/api/market/overview', route => route.fulfill({ json: overview }));
  await page.route('**/api/market/items', route => route.fulfill({ json: items }));
  const requests: string[] = [];
  await page.route('**/api/market/item?*', route => {
    requests.push(new URL(route.request().url()).search);
    return route.fulfill({ json: { item: { ...items.items[0], appid: 1067 }, ticks: 30, candles } });
  });
  await page.addInitScript(() => localStorage.setItem('wt-market-range', '0'));
  await page.goto('/market/?item=1');
  await expect(page.locator('.market-detail h2')).toHaveText(items.items[0].name);
  await page.goto('/market/?item=9999');
  await expect(page.locator('.market-notice')).toBeVisible();
  expect(requests).toEqual(['?id=1&bucket=3600']);
});

test('market sort controls support keyboard and phone navigation and announce direction', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await quotes(page);
  await page.goto('/market/');
  const header = page.getByRole('columnheader', { name: /现价/ });
  const sort = header.getByRole('button');
  await expect(sort).toBeVisible();
  expect((await sort.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await sort.focus();
  await sort.press('Enter');
  await expect(header).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('.market-name').first()).toContainText('F-16XL');
  await sort.press('Space');
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  await expect(page.locator('.market-name').first()).toContainText('F-16A');
  await expect(sort).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

for (const [language, state] of [
  ['en', /^Updated \d+ min ago · Next \d\d:\d\d$/],
  ['de', /^Vor \d+ Min\. aktualisiert · Nächste \d\d:\d\d$/],
  ['fr', /^Mis à jour il y a \d+ min · prochaine \d\d:\d\d$/],
] as const)
  test(`the state of the market has no Chinese left on the ${language} page`, async ({ page }) => {
    await quotes(page);
    await page.goto(`/${language}/market/`);
    await expect(page.locator('.market-name')).toHaveCount(5);
    await expect(page.locator('.market-updated')).toHaveText(state);
    await expect(page.locator('.market-index')).not.toHaveText(/\p{Script=Han}/u);
  });

test('a reload keeps the ranking, the order and the page of the list', async ({ page }) => {
  const many = Array.from({ length: 230 }, (_, i) => item(i + 1, `商品 ${i + 1}`, 1000 - i, i % 2 ? i + 1 : -i - 1));
  await quotes(page, { ...items, items: many });
  await page.goto('/market/');
  const pager = page.locator('.market-pager'), names = page.locator('.market-name');
  const pressed = page.getByRole('group', { name: '列表', exact: true }).locator('[aria-pressed=true]');
  await page.getByRole('button', { name: '跌幅榜' }).click();
  await page.getByRole('button', { name: '下一页' }).click();
  await expect(pager).toContainText('2 / 2');
  const first = await names.first().innerText();
  await expect.poll(() => page.evaluate(() => history.state?.marketFilters?.page)).toBe(1);
  await page.reload();
  await expect(pressed).toHaveText('跌幅榜');
  await expect(pager).toContainText('2 / 2');
  await expect(names.first()).toHaveText(first);
  // A new order starts at its first page and keeps to the items of the ranking.
  await page.getByRole('columnheader', { name: '现价 (GJN)' }).click();
  await expect(pressed).toHaveText('跌幅榜');
  await expect(pager).toContainText('1 / 2');
  await page.getByRole('columnheader', { name: '现价 (GJN)' }).click();
  await expect(names.first()).toHaveText('商品 229');
  await expect.poll(() => page.evaluate(() => history.state?.marketFilters?.rankSort)).toEqual({ key: 'price', dir: 1 });
  await page.reload();
  await expect(pressed).toHaveText('跌幅榜');
  await expect(names.first()).toHaveText('商品 229');
  // Another visit starts anew, and so does a shared link.
  await page.goto('about:blank');
  await page.goto('/market/');
  await expect(names.first()).toHaveText('商品 230');
  await expect(page.getByRole('columnheader', { name: '涨跌幅' })).toHaveClass(/sorted/);
});

test('a reload right after a choice keeps that choice', async ({ page }) => {
  await quotes(page);
  await page.goto('/market/');
  const kept = () => page.evaluate(() => history.state?.marketFilters?.kind);
  // The list as it opened is kept before the choice is made.
  await expect.poll(kept).toBe('all');
  // In one go: the reload does not wait for anything the page does later.
  await page.locator('.market-kinds button').filter({ hasText: '涂装' }).evaluate((button: HTMLButtonElement) => {
    button.click();
    setTimeout(() => location.reload(), 30);
  });
  await page.waitForEvent('load');
  await expect(page.getByRole('group', { name: '商品类型' }).getByRole('button', { name: /^涂装/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.market-name')).toHaveText(['虎式坦克涂装', 'F-16A 涂装']);
  // Nor does the pause after typing bring back an older choice.
  await page.getByRole('searchbox', { name: '搜索商品' }).fill('涂装');
  await page.getByRole('button', { name: '涨幅榜', exact: true }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === '涂装');
  expect(await page.evaluate(() => history.state.marketFilters)).toMatchObject({ kind: 'skin', tab: 'gainers', search: '涂装' });
});

test('a filtered watchlist distinguishes no matches from no saved items', async ({ page }) => {
  await quotes(page);
  await page.goto('/market/');
  const star = page.locator('.market-board .market-star').first();
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '自选 ★' }).click();
  const search = page.getByRole('searchbox', { name: '搜索商品' });
  const status = page.locator('.market-board [role=status]');
  await search.fill('黄金箱');
  await expect(status).toHaveText('没有符合条件的商品。');
  await search.clear();
  await expect(page.locator('.market-name')).toHaveText(['虎式坦克涂装']);
  await page.locator('.market-name').click();
  const detailStar = page.locator('.market-detail .market-star');
  await expect(detailStar).toHaveAttribute('aria-pressed', 'true');
  await detailStar.click();
  await expect(detailStar).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('自选为空');
});

test('stars set in two tabs all stay', async ({ context }) => {
  const [one, two] = [await context.newPage(), await context.newPage()];
  for (const page of [one, two]) {
    await quotes(page);
    await page.goto('/market/');
    await expect(page.locator('.market-name')).toHaveCount(5);
  }
  const star = (page: typeof one, row: number) => page.locator('.market-star').nth(row);
  await star(two, 0).click();
  await expect(star(one, 0)).toHaveClass(/on/);
  await star(one, 1).click();
  await expect(star(two, 1)).toHaveClass(/on/);
  await star(two, 0).click();
  await expect(star(one, 0)).not.toHaveClass(/on/);
  expect(await one.evaluate(() => JSON.parse(localStorage.getItem('wt-market-fav')!))).toEqual([2]);
});

/** For the index and the price chart: how many pixels have the colour that the page gives its grid lines, and that of `other`. */
const gridPixels = (page: import('@playwright/test').Page, other = '') =>
  page.evaluate((other) => {
    const probe = document.createElement('canvas').getContext('2d')!;
    const colour = (value: string) => {
      probe.fillStyle = value;
      probe.fillRect(0, 0, 1, 1);
      return [...probe.getImageData(0, 0, 1, 1).data.slice(0, 3)].join();
    };
    const line = getComputedStyle(document.querySelector('.market-page')!).getPropertyValue('--line').trim();
    const count = (box: string, wanted: string) => {
      let found = 0;
      for (const canvas of document.querySelectorAll<HTMLCanvasElement>(`${box} canvas`)) {
        if (!canvas.width || !canvas.height) continue;
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < data.length; i += 4)
          if (data[i + 3] === 255 && data.slice(i, i + 3).join() === wanted) found++;
      }
      return found;
    };
    const boxes = ['.market-index-chart', '.market-price-chart'];
    return {
      line,
      drawn: boxes.every((box) => count(box, colour(line)) > 200),
      old: other ? boxes.some((box) => count(box, colour(other)) > 200) : false,
    };
  }, other);

test('the charts take the colours of the theme at once, as after a reload', async ({ page }) => {
  await quotes(page);
  await page.goto('/market/?item=1');
  await expect(page.locator('.market-price-chart canvas').first()).toBeVisible();
  await expect.poll(async () => (await gridPixels(page)).drawn).toBe(true);
  const { line: light } = await gridPixels(page);
  await page.locator('.theme-control').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => gridPixels(page, light)).toMatchObject({ drawn: true, old: false });
  const { line: dark } = await gridPixels(page);
  expect(dark).not.toBe(light);
  await page.reload();
  await expect.poll(() => gridPixels(page, light)).toEqual({ line: dark, drawn: true, old: false });
});

test('a poll without a new round leaves the index chart alone, and a hidden tab does not poll', async ({ page }) => {
  let asked = 0;
  await quotes(page);
  await page.route('**/api/market/overview', (route) => { asked++; return route.fulfill({ json: overview }); });
  await page.clock.install();
  await page.goto('/market/');
  const chart = page.locator('.market-index-chart > div').first();
  await expect(chart).toBeVisible();
  await expect(page.locator('.market-name')).toHaveCount(5);
  await chart.evaluate((element) => { element.dataset.same = 'yes'; });
  const before = asked;
  await page.clock.runFor(61000);
  await expect.poll(() => asked).toBe(before + 1);
  await expect(page.locator('.market-updated')).toContainText('更新于');
  await expect(chart).toHaveAttribute('data-same', 'yes');
  const hide = (hidden: boolean) => page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await hide(true);
  await page.clock.runFor(300000);
  expect(asked).toBe(before + 1);
  // Looked at again it catches up at once, and only once.
  await hide(false);
  await expect.poll(() => asked).toBe(before + 2);
  await hide(false);
  await page.clock.runFor(1000);
  expect(asked).toBe(before + 2);
});
