import { expect, test } from '@playwright/test';

const tank = (id: string, name: string, nation: string, wins: number, games: number) => ({
  id,
  name,
  nation,
  br: 12.7,
  image: `https://static.encyclopedia.warthunder.com/slots/${id}.png`,
  wins,
  games,
  winRate: games ? wins / games : null,
});
// As the server sends it: premium vehicles by win rate, whatever their number of games.
const data = {
  updated_at: '2026-10-21T12:00:00.000Z',
  mode: 'ground_realistic',
  month: '2026-10',
  months: ['2026-10', '2026-09'],
  from: '2026-10-01',
  to: '2026-10-21',
  brackets: [
    {
      id: 'all',
      label: '全部',
      min: 1,
      max: 99,
      battles: 6,
      nations: [
        { nation: 'germany', wins: 12, games: 20, winRate: 0.6 },
        { nation: 'usa', wins: 8, games: 20, winRate: 0.4 },
      ],
    },
    { id: '10+', label: '10.0+', min: 10, max: 99, battles: 6, nations: [] },
  ],
  tanks: { battles: 40, vehicles: [tank('ussr_t_80bvm', 'T-80BVM', 'ussr', 100, 100)] },
  premiums: {
    pending: [tank('germ_leopard_2a8', '豹 2A8', 'germany', 0, 0), tank('sw_leopard_2a8no', '豹 2A8NO', 'sweden', 0, 0)],
    vehicles: [
      tank('jp_type_10', '10 式', 'japan', 3, 4),
      { ...tank('skip', '不符合条件', 'usa', 80, 80), br: 11.3 },
      tank('ussr_bmpt_72', 'BMPT-72', 'ussr', 40, 70),
      { ...tank('premium', '11.7 车辆', 'china', 55, 110), br: 11.7 },
      tank('us_m1a2_sep2_abrams', 'M1A2 SEPv2', 'usa', 30, 66),
    ],
  },
};

test('the home card opens the same monthly Ground RB premium ranking', async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: {} }));
  await page.route('**/stats/nation-winrates.json*', route => route.fulfill({ json: data }));
  await page.goto('/');
  const card = page.locator('.home-vehicles');
  await expect(card.locator('h2')).toContainText('金币车辆 11.7+ · 陆战历史 RB · 2026-10');
  await expect(card.locator('li span').first()).toHaveText('BMPT-72');
  await card.locator('h2 a').click();
  await expect(page.locator('ol.winrate-tanks li .winrate-tank b').first()).toHaveText('BMPT-72');
});

// Air realistic battles: nations only.
const air = {
  ...data,
  mode: 'air_realistic',
  brackets: [
    {
      id: 'all',
      label: '全部',
      min: 1,
      max: 99,
      battles: 9,
      nations: [
        { nation: 'usa', wins: 30, games: 50, winRate: 0.6 },
        { nation: 'ussr', wins: 20, games: 50, winRate: 0.4 },
        { nation: 'sweden', wins: 5, games: 10, winRate: 0.5 },
      ],
    },
  ],
  tanks: { battles: 0, vehicles: [] },
};

test('win rates switch between ground nations, the premium vehicle ranking and air nations', async ({ page }) => {
  await page.route(/^https:\/\/(?!static\.encyclopedia\.warthunder\.com\/)/, (route) => route.abort());
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
  const requested: string[] = [];
  await page.route(/\/(?:api\/stats\/nation-winrates|stats\/nation-winrates\.json)/, (route) => {
    const url = new URL(route.request().url());
    requested.push(url.search);
    const selected = url.searchParams.get('month') === '2026-09' ? { ...data, month: '2026-09', premiums: { ...data.premiums, pending: [] } } : data;
    return route.fulfill({ json: url.searchParams.get('mode') === 'air' ? air : selected });
  });
  await page.goto('/winrates/');
  await expect(page.getByRole('heading', { name: '胜率统计', level: 1 })).toBeVisible();
  const nations = page.locator('.wr-heat tbody th');
  await expect(page.locator('.wr-heat thead button')).toContainText(['10.0+', '全部']);
  await expect(nations).toHaveText(['德国', '美国']);
  await page.getByRole('button', { name: '空战系别' }).click();
  await expect(page).toHaveURL(/\/winrates\/\?view=air$/);
  await expect(nations).toHaveText(['美国', '苏联', '瑞典']);
  // Back to ground: the data already read is reused.
  await page.getByRole('button', { name: '陆战系别' }).click();
  await expect(nations).toHaveText(['德国', '美国']);
  expect(requested).toEqual(['?interval=1', '?interval=1&mode=air']);
  await page.getByRole('button', { name: '金币车辆 11.7+' }).click();
  await expect(page).toHaveURL(/\/winrates\/\?view=tanks$/);
  // Ranked from 30 games by win rate; fewer games are listed below without a rank.
  const ranked = page.locator('ol.winrate-tanks li');
  await expect(ranked.locator('.winrate-tank b')).toHaveText(['BMPT-72', '11.7 车辆', 'M1A2 SEPv2']);
  await expect(ranked.locator('.winrate-rank')).toHaveText(['1', '2', '3']);
  await expect(ranked.first().locator('strong')).toHaveText('57.1%');
  await expect(ranked.first().locator('.winrate-tank small')).toContainText('苏联 · 12.7');
  await expect(ranked.first().locator('.winrate-tank-image img')).toHaveAttribute('src', /\/slots\/ussr_bmpt_72\.png$/);
  await expect(page.locator('ul.winrate-tanks:not(.winrate-pending) li .winrate-tank b')).toHaveText(['10 式战车']);
  const pending = page.locator('.winrate-pending li');
  await expect(pending.locator('.winrate-tank b')).toHaveText(['豹 2A8', '豹 2A8NO']);
  await expect(pending.locator('strong')).toHaveText(['待统计', '待统计']);
  await expect(pending.locator('.winrate-bar')).toHaveCount(0);
  await expect(pending.locator('.winrate-rank')).toHaveText(['–', '–']);
  // The theme hides the heading timestamp. The sample period stays visible inside the panel.
  await expect(page.locator('.winrate-meta[role=status]')).toContainText(/数据更新于 .*2026/);
  await expect(page.locator('.winrate-tank-meta')).toBeVisible();
  await expect(page.locator('.winrate-tank-meta')).toContainText('2026-10-01 – 2026-10-21');
  await expect(page.locator('.winrate-tank-meta')).toContainText('陆战历史 RB');
  const image = await ranked.first().locator('.winrate-tank-image img').boundingBox();
  expect(image!.width).toBeLessThanOrEqual(60);
  expect(image!.height).toBeLessThanOrEqual(30);
  await page.screenshot({ path: 'artifacts/winrates/tanks-desktop.png', fullPage: true });
  // The view survives a reload, also on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('ol.winrate-tanks li')).toHaveCount(3);
  await expect(page.locator('.winrate-pending li')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'artifacts/winrates/tanks-mobile.png', fullPage: true });
  await page.getByLabel('统计月份').selectOption('2026-09');
  await expect(page.locator('.winrate-pending')).toHaveCount(0);
  await page.getByLabel('统计月份').selectOption('2026-10');
  await expect(page.locator('.winrate-pending li')).toHaveCount(2);
});

test('the heatmap tells missing samples from losses and scrolls inside its own box on phones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/^https:\/\//, route => route.abort());
  await page.route('**/api/accounts/session', route => route.fulfill({ json: { user: null } }));
  await page.route(/\/(?:api\/stats\/nation-winrates|stats\/nation-winrates\.json)/, route => {
    const isAir = route.request().url().includes('mode=air');
    const source = isAir ? air : data, all = source.brackets[0];
    // The first range has every nation, the second one nation that lost both games, the others nothing.
    const ranges = Array.from({ length: isAir ? 14 : 13 }, (_, i) => ({
      id: String(i + 1), label: `${i + 1}.0–${i + 2}.0`, min: i + 1, max: i + 2, battles: i > 1 ? 0 : i ? 1 : all.battles,
      nations: i > 1 ? [] : i ? [{ nation: 'usa', games: 2, wins: 0, winRate: 0 }] : all.nations,
    }));
    return route.fulfill({ json: { ...source, brackets: [all, ...ranges] } });
  });
  await page.goto('/winrates/');
  const heads = page.locator('.wr-heat thead button'), usa = page.locator('.wr-heat tbody tr[data-nation="usa"]');
  await expect(heads).toHaveCount(14);
  await expect(heads.last()).toContainText('全部');
  await expect(page.locator('.wr-heat tbody tr')).toHaveCount(2);
  await expect(usa.locator('td[data-br="1"] strong')).toHaveText('40.0%');
  await expect(usa.locator('td[data-br="2"] strong')).toHaveText('0.0%');
  await expect(usa.locator('td[data-br="2"]')).toHaveAttribute('title', /美国 · 2\.0–3\.0 · 0\.0% · .*0 \/ 2 · 少于 300 人次/);
  await expect(usa.locator('td[data-br="3"]')).toHaveAttribute('data-missing', 'true');
  await expect(usa.locator('td[data-br="3"]')).toHaveText('—');
  // One range is chosen by its heading and stays in the address.
  await heads.nth(1).click();
  await expect(heads.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/[?&]br=2(?:&|$)/);
  await heads.nth(1).click();
  await expect(heads.last()).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '空战系别' }).click();
  await expect(heads).toHaveCount(15);
  const region = page.locator('.wr-heat-region');
  expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await region.focus();
  await page.keyboard.press('End');
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
