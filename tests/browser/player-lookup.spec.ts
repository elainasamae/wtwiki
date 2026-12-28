import { expect, test, type Page } from '@playwright/test';
import { createGaijinAccount } from '../../src/self-host/gaijin-account';
import { createPlayerStats } from '../../src/self-host/player-stats';
import { createGaijin } from '../helpers/gaijin';
import { playerAccounts, playerSession } from '../helpers/player-session';
import { requireFixedAdmin } from '../../src/accounts/server';

// Exercise the real access check and query handlers with a mock account service and Gaijin.
async function lookup(page: Page, options: Parameters<typeof createGaijin>[0] & { configured?: boolean } = {}) {
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await page.context().addCookies([{ name: '__Host-wt_session', value: playerSession, url: 'https://127.0.0.1/', secure: true, httpOnly: true }]);
  const accounts = playerAccounts();
  await page.route('**/api/player-access', async (route) => {
    const request = new Request(route.request().url(), { headers: await route.request().allHeaders() });
    const denied = await requireFixedAdmin(request, accounts);
    await route.fulfill({ status: denied?.status ?? 204 });
  });
  const gaijin = createGaijin(options);
  const env = options.configured === false ? {} : { WT_GAIJIN_EMAIL: 'service@example.test', WT_GAIJIN_PASSWORD: 'secret' };
  const service = createPlayerStats({ fetcher: gaijin.fetcher, log: () => {}, account: createGaijinAccount({ env, fetcher: gaijin.fetcher, log: () => {} }) });
  for (const [path, answer] of [['player-stats', service.handler], ['player-search', service.search]] as const)
    await page.route(`**/api/${path}?**`, async (route) => {
      const request = new Request(route.request().url(), { headers: await route.request().allHeaders() });
      const response = await answer(request, accounts);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() }).catch(() => undefined); // The page left for another player.
    });
  await page.route('https://avatars.warthunder.com/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#789"/></svg>' }));
  await page.route('**/api/replays?**', (route) => {
    const nickname = new URL(route.request().url()).searchParams.get('nickname');
    return route.fulfill({ json: { nickname, total: 0, since: null, battles: [], items: [], fetchedAt: '2026-12-28T00:00:00Z' } });
  });
  return gaijin;
}
const career = (page: Page, name = '生涯统计') => page.getByRole('region', { name });
const cells = (page: Page, table: string, row: string) =>
  career(page).getByRole('table', { name: table }).getByRole('row').filter({ has: page.getByRole('rowheader', { name: row, exact: true }) }).getByRole('cell');

test('a denied or unavailable access check redirects without starting a player query', async ({ page }) => {
  const queries: string[] = [];
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (['/api/binding', '/api/replays', '/api/player-stats', '/api/player-search'].includes(path)) queries.push(path);
    return route.fulfill({ status: 503, json: {} });
  });
  for (const status of [403, 503, 200]) {
    await page.route('**/api/player-access', (route) => route.fulfill({ status }));
    await page.goto('/en/player/?nickname=popPower');
    await expect(page).toHaveURL(/\/en\/winrates\/$/);
    await expect(page.locator('.stats-tabs')).toBeVisible();
    await expect(page.locator('.stats-tabs a[href*="/player/"]')).toHaveCount(0);
  }
  expect(queries).toEqual([]);
});

test('an expired session redirects on the next lookup without contacting Gaijin', async ({ page }) => {
  const gaijin = await lookup(page);
  await page.goto('/player/');
  const field = page.getByLabel('玩家昵称');
  await expect(field).toBeVisible();
  await page.context().clearCookies();
  await field.fill('popPower');
  await field.press('Enter');
  await expect(page).toHaveURL(/\/winrates\/$/);
  expect(gaijin.asked).toEqual([]);
});

for (const width of [390, 1440])
  test(`a player never seen before is shown like on the official page at ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    const gaijin = await lookup(page);
    await page.goto('/player/');
    await expect(career(page)).toHaveCount(0);
    await page.getByLabel('玩家昵称').fill('popPower');
    await page.getByRole('button', { name: '查询', exact: true }).click();
    const card = career(page);
    await expect(card.getByRole('heading', { level: 2 })).toHaveText('╂TEST╂popPower');
    for (const text of ['账号等级20', '头衔空战王牌', '联队Test Squadron', '注册于2014/5/1']) await expect(card).toContainText(text);
    await expect(card.getByRole('img', { name: 'popPower 的官网头像' })).toHaveAttribute('referrerpolicy', 'no-referrer');
    await expect(cells(page, '生涯统计', '街机模式')).toHaveText(['200', '110', '55.0%', '310', '390', '253', '160', '0', '12 小时']);
    await expect(cells(page, '生涯统计', '历史模式')).toHaveText(['1,000', '480', '48.0%', '2,222', '3,072', '628', '3,119', '15', '234 小时']);
    await expect(cells(page, '生涯统计', '全真模式')).toHaveText(['0', ...Array(8).fill('—')]);
    // The classes of the mode with the most battles first.
    await expect(cells(page, '载具类型', '直升机')).toHaveText(['10', '1', '9', '0', '0.5 小时']);
    await card.getByRole('button', { name: '街机模式' }).click();
    await expect(cells(page, '载具类型', '飞机')).toHaveText(['300', '250', '40', '0', '10 小时']);
    await expect(cells(page, '载具类型', '直升机')).toHaveCount(0);
    await expect(cells(page, '拥有载具', '苏联')).toHaveText(['120', '30']);
    await expect(card).toContainText('实时数据来自 Gaijin 公开接口');
    await expect(page.locator('body')).not.toContainText('ThunderSkill');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    expect(gaijin.errors).toEqual([]);
  });

test('typing suggests players by the beginning of the name; one is chosen by mouse or keyboard', async ({ page }) => {
  const gaijin = await lookup(page);
  await page.goto('/player/');
  const input = page.getByLabel('玩家昵称'), options = page.getByRole('listbox', { name: '昵称建议' }).getByRole('option');
  await input.pressSequentially('POP', { delay: 20 });
  await expect(options).toHaveText(['popPower', 'poppower', 'popPower2']);
  expect(gaijin.count('search'), 'one question after the last letter').toBe(1);
  await options.nth(2).click();
  await expect(input).toHaveValue('popPower2');
  await expect(options).toHaveCount(0);
  await expect(career(page).getByRole('heading', { level: 2 })).toContainText('popPower2');
  // The list held every name with that beginning: a longer text needs no new question.
  await input.fill('popp');
  await expect(options).toHaveCount(3);
  await input.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', (await options.nth(0).getAttribute('id'))!);
  await input.press('Escape');
  await expect(options).toHaveCount(0);
  // The first arrow opens the list again, the next two go to the second name.
  for (let press = 0; press < 3; press++) await input.press('ArrowDown');
  const second = (await options.nth(1).textContent())!;
  await input.press('Enter');
  await expect(input).toHaveValue(second);
  await expect(page).toHaveURL(new RegExp(`nickname=${second}$`));
  expect(gaijin.asked.filter((asked) => asked.service === 'search' && asked.about.toLowerCase() === 'popp')).toHaveLength(0);
});

test('a click on the field offers the names of this browser without asking anybody', async ({ page }) => {
  const gaijin = await lookup(page);
  await page.goto('/player/');
  await page.evaluate(() => localStorage.setItem('wt-recent-nicknames', JSON.stringify(['popPower', 'Pilot@live'])));
  await page.reload();
  const input = page.getByLabel('玩家昵称'), options = page.getByRole('option');
  await expect(input).toHaveValue('popPower');
  await input.click();
  await expect(options).toHaveText(['Pilot@live']);
  await page.waitForTimeout(400);
  expect(gaijin.asked).toEqual([]);
  await options.click();
  await expect(career(page).getByRole('heading', { level: 2 })).toContainText('Pilot@live');
});

test('Enter without a chosen suggestion looks up what was typed', async ({ page }) => {
  await lookup(page);
  await page.goto('/player/');
  const input = page.getByLabel('玩家昵称');
  await input.fill('poppower');
  await expect(page.getByRole('option')).not.toHaveCount(0);
  await input.press('Enter');
  await expect(page).toHaveURL(/nickname=poppower$/);
  await expect(career(page).getByRole('heading', { level: 2 })).toContainText('poppower');
  await expect(page.getByRole('option')).toHaveCount(0);
});

test('a wrong case names the real players, and one click shows them', async ({ page }) => {
  await lookup(page);
  await page.goto('/player/?nickname=PopPower2');
  await expect(career(page)).toContainText('没有找到使用这个昵称的玩家。昵称区分大小写，请核对拼写。');
  await career(page).getByRole('button', { name: 'popPower2', exact: true }).click();
  await expect(career(page).getByRole('heading', { level: 2 })).toContainText('popPower2');
  await expect(page.getByLabel('玩家昵称')).toHaveValue('popPower2');
  await expect(page).toHaveURL(/nickname=popPower2$/);
});

test('a missing player, an account without the game and a server without an account have answers of their own', async ({ page }) => {
  await lookup(page, { players: { 7: 'NoGame' }, answer: ({ service }) => (service === 'profile' ? Response.json({ result: { success: false, error: 'OBSOLETE_USER_PROFILE' } }) : undefined) });
  await page.goto('/player/?nickname=Nobody');
  await expect(career(page)).toContainText('没有找到使用这个昵称的玩家');
  await expect(career(page).getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '玩家数据' })).toBeHidden();
  await page.goto('/player/?nickname=NoGame');
  await expect(career(page)).toContainText('这个账号没有战争雷霆的游戏数据。');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await lookup(page, { configured: false });
  await page.goto('/player/?nickname=popPower');
  await expect(career(page)).toContainText('玩家查询尚未配置，暂时无法读取玩家资料。');
  await expect(career(page).getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '玩家数据' })).toContainText('未找到该昵称的对局记录');
});

test('an outage is told in the section and the retry shows the figures', async ({ page }) => {
  await lookup(page);
  // The first answer is a gateway's error page; a 404 of a server without the service is no missing player either.
  const broken = [{ status: 502, contentType: 'text/html', body: '<h1>502 Bad Gateway</h1>' }, { status: 404, json: { error: 'Not found' } }];
  await page.route('**/api/player-stats?**', (route) => (broken.length ? route.fulfill(broken.shift()!) : route.fallback()));
  await page.goto('/player/?nickname=popPower');
  const retry = career(page).getByRole('button', { name: '重试' });
  for (const left of [1, 0]) {
    await expect(career(page)).toContainText('Gaijin 接口暂时无法访问，请稍后再试。');
    expect(broken).toHaveLength(left);
    await retry.click();
  }
  await expect(career(page).getByRole('table', { name: '生涯统计' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Bad Gateway');
});

test('a slow answer for the player before never shows under the next name', async ({ page }) => {
  let release = () => {};
  const slow = new Promise<undefined>((resolve) => (release = () => resolve(undefined)));
  const gaijin = await lookup(page, { players: { 1: 'Slow', 2: 'Next' }, answer: ({ service, about }) => (service === 'profile' && about === '1' ? (slow as never) : undefined) });
  await page.goto('/player/?nickname=Slow');
  await expect(career(page)).toContainText('正在从 Gaijin 读取玩家资料…');
  await expect.poll(() => gaijin.count('profile')).toBe(1);
  await page.getByLabel('玩家昵称').fill('Next');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await expect(career(page).getByRole('heading', { level: 2 })).toContainText('Next');
  release();
  await expect(career(page).getByRole('heading', { level: 2 })).not.toContainText('Slow');
});

test('a picture that does not load leaves the default one', async ({ page }) => {
  await lookup(page);
  await page.route('https://avatars.warthunder.com/**', (route) => route.abort());
  await page.goto('/player/?nickname=popPower');
  await expect(career(page).locator('[aria-label="默认玩家头像"]')).toBeVisible();
});

for (const [language, title, winRate, detail, source] of [
  ['en', 'Career Statistics', '55.0%', 'Ace', "Live data from Gaijin's public interface"],
  ['de', 'Karrierestatistik', '55,0\u00a0%', 'Stufe20', 'Echtzeitdaten aus der öffentlichen Schnittstelle von Gaijin'],
  ['ru', 'Статистика карьеры', '55,0\u00a0%', 'Уровень', 'Данные в реальном времени из открытого интерфейса Gaijin'],
  ['pl', 'Statystyki kariery', '55,0%', 'Poziom', 'Dane na żywo z publicznego interfejsu Gaijin'],
] as const)
  test(`the section is written in the language of the page (${language})`, async ({ page }) => {
    await lookup(page);
    await page.goto(`/${language}/player/?nickname=popPower`);
    const card = career(page, title);
    await expect(card).toContainText(source);
    await expect(card).toContainText(detail);
    await expect(card.locator('tbody tr').first().getByRole('cell').nth(2)).toHaveText(winRate);
    expect(await card.innerText()).not.toMatch(/\p{Script=Han}/u);
  });

test('names of players and squadrons are never translated', async ({ page }) => {
  const { profile } = await import('../helpers/gaijin');
  await lookup(page, { players: { 5: '战斗机' }, profiles: { 5: { ...profile('战斗机', '5'), clanTag: '直升机', clanName: '全部' } } });
  await page.goto('/en/player/?nickname=战斗机');
  const card = career(page, 'Career Statistics');
  await expect(card.getByRole('heading', { level: 2 })).toHaveText('直升机战斗机');
  await expect(card).toContainText('全部');
});
