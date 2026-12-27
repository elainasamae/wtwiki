import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { createPlayerStats } from '../../src/self-host/player-stats';

// The page asks the real service of the server; only ThunderSkill behind it is replaced.
const sample = readFileSync('tests/fixtures/thunderskill/sample.json', 'utf8');
type Raw = { stats: Record<string, unknown> & Record<'a' | 'r' | 's', Record<string, unknown>> };
const record = (nick: string, change: (raw: Raw['stats']) => void = () => {}) => {
  const raw = JSON.parse(sample) as Raw;
  raw.stats.nick = nick;
  change(raw.stats);
  return Response.json(raw);
};
const missing = () => new Response('not found', { status: 404, headers: { 'Content-Type': 'text/html; charset=UTF-8' } });

async function thunderSkill(page: Page, answer: (nick: string) => Response | Promise<Response>) {
  const asked: string[] = [];
  const service = createPlayerStats({
    fetcher: (async (input) => {
      const nick = decodeURIComponent(new URL(String(input)).pathname.split('/')[3]);
      asked.push(nick);
      return answer(nick);
    }) as typeof fetch,
  });
  await page.route('**/api/player-stats?**', async (route) => {
    const response = await service.handler(new Request(route.request().url()));
    await route
      .fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
      .catch(() => undefined); // The page left for another player.
  });
  await page.route('**/api/player-profile?**', (route) => route.fulfill({ status: 503, json: { status: 'unavailable', profile: null } }));
  await page.route('**/api/replays?**', (route) => {
    const nickname = new URL(route.request().url()).searchParams.get('nickname');
    return route.fulfill({ json: { nickname, total: 0, since: null, battles: [], items: [], fetchedAt: '2026-12-28T00:00:00Z' } });
  });
  return asked;
}
const career = (page: Page, name = '生涯统计') => page.getByRole('region', { name });

for (const width of [390, 1440])
  test(`a search shows the career per mode with its date and source at ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.clock.setFixedTime(new Date('2026-12-28T04:00:00Z'));
    await thunderSkill(page, (nick) => record(nick));
    await page.goto('/player/');
    await expect(career(page)).toHaveCount(0);
    await page.getByLabel('玩家昵称').fill('SamplePilot');
    await page.getByRole('button', { name: '查询', exact: true }).click();
    const card = career(page);
    const row = (mode: string) => card.getByRole('row').filter({ has: page.getByRole('rowheader', { name: mode }) }).getByRole('cell');
    await expect(row('街机模式')).toHaveText(['219', '104', '47.5%', '442', '1.6', '3.2', '0.4', '2.8', '1.31', '54.1']);
    await expect(row('历史模式')).toHaveText(['0', ...Array(9).fill('—')]);
    // Deaths unknown: no kills per death either.
    await expect(row('全真模式')).toHaveText(['1', '0', '0.0%', '—', '—', '0.0', '0.0', '0.0', '0.00', '0.0']);
    await expect(card.locator('h2')).toContainText('数据日期 2018/10/1');
    await expect(card.locator('h2')).toContainText('ThunderSkill 评级：普通玩家');
    await expect(card).toContainText('这些数据已有 8 年没有更新，可能与现在差别很大。');
    await expect(card).toContainText('数据来自第三方网站 ThunderSkill，可能不完整或已经过时');
    await expect(card.getByRole('link', { name: '在 ThunderSkill 查看' })).toHaveAttribute('href', 'https://thunderskill.com/en/stat/SamplePilot');
    await expect(card).not.toContainText('小字是');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });

test('changes since the reading before stand beside the figures', async ({ page }) => {
  await thunderSkill(page, (nick) => record(nick, (raw) => {
    raw.last_stat = '2026-12-20 12:00:00';
    raw.pre_last_stat = '2026-11-20 12:00:00';
    Object.assign(raw.a, { prev_winrate: 46, prev_kb: 3.4 });
  }));
  await page.clock.setFixedTime(new Date('2026-12-28T04:00:00Z'));
  await page.goto('/player/?nickname=SamplePilot');
  await expect(career(page).locator('td small')).toHaveText(['+1.5', '−0.2']);
  await expect(career(page)).toContainText('小字是与上一次记录（2026/11/20）相比的变化。');
  await expect(career(page)).not.toContainText('没有更新');
});

test('a player missing at ThunderSkill gets a clear answer and the rest of the page', async ({ page }) => {
  await thunderSkill(page, missing);
  await page.goto('/player/?nickname=popPower');
  await expect(career(page)).toContainText('ThunderSkill 还没有收录这名玩家，暂时没有生涯统计。昵称区分大小写，请核对拼写。');
  await expect(career(page).getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '玩家数据' })).toContainText('未找到该昵称的对局记录');
});

test('a record without battles shows no table and no date', async ({ page }) => {
  await thunderSkill(page, (nick) => record(nick, (raw) => {
    raw.last_stat = '2026-12-28 02:01:03';
    for (const mode of ['a', 'r', 's'] as const) for (const key of Object.keys(raw[mode])) raw[mode][key] = null;
  }));
  await page.goto('/player/?nickname=Maverick');
  await expect(career(page)).toContainText('ThunderSkill 有这名玩家的记录，但其中没有对局数据。');
  await expect(career(page).getByRole('table')).toHaveCount(0);
  await expect(career(page).locator('time')).toHaveCount(0);
});

test('an outage is told in the section and the retry shows the figures', async ({ page }) => {
  await thunderSkill(page, (nick) => record(nick));
  // The first answer is a gateway's error page; a 404 of a server without the service is no missing player either.
  const broken = [{ status: 502, contentType: 'text/html', body: '<h1>502 Bad Gateway</h1>' }, { status: 404, json: { error: 'Not found' } }];
  await page.route('**/api/player-stats?**', (route) => (broken.length ? route.fulfill(broken.shift()!) : route.fallback()));
  await page.goto('/player/?nickname=SamplePilot');
  const retry = career(page).getByRole('button', { name: '重试' });
  for (const left of [1, 0]) {
    await expect(career(page)).toContainText('生涯统计暂时无法读取，不影响下方的战绩查询。');
    expect(broken).toHaveLength(left);
    await retry.click();
  }
  await expect(career(page).getByRole('table')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Bad Gateway');
});

test('a slow answer for the player before never shows under the next name', async ({ page }) => {
  let release = () => {};
  const slow = new Promise<void>((resolve) => (release = resolve));
  const asked = await thunderSkill(page, async (nick) => {
    if (nick === 'Slow') await slow;
    return record(nick, (raw) => Object.assign(raw.a, { mission: nick === 'Slow' ? 111 : 222, win: 1 }));
  });
  await page.goto('/player/?nickname=Slow');
  await expect(career(page)).toContainText('正在读取生涯统计…');
  await expect.poll(() => asked).toEqual(['Slow']);
  await page.getByLabel('玩家昵称').fill('Next');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await expect(career(page).locator('tbody tr').first()).toContainText('222');
  release();
  await expect(career(page).getByRole('link')).toHaveAttribute('href', /\/Next$/);
  await expect(career(page).locator('tbody tr').first()).toContainText('222');
});

for (const [language, title, winRate, notice] of [
  ['en', 'Career Statistics', '47.5%', "These figures have not been updated for 8 years and may differ greatly from today's."],
  ['de', 'Karrierestatistik', '47,5\u00a0%', 'Diese Werte wurden seit 8 Jahren nicht aktualisiert und können stark vom heutigen Stand abweichen.'],
  ['ru', 'Статистика карьеры', '47,5\u00a0%', 'Эти данные не обновлялись 8 лет и могут сильно отличаться от нынешних.'],
] as const)
  test(`the section is written in the language of the page (${language})`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-28T04:00:00Z'));
    await thunderSkill(page, (nick) => record(nick));
    await page.goto(`/${language}/player/?nickname=SamplePilot`);
    const card = career(page, title);
    await expect(card).toContainText(notice);
    await expect(card.locator('tbody tr').first().getByRole('cell').nth(2)).toHaveText(winRate);
    expect(await card.innerText()).not.toMatch(/\p{Script=Han}/u);
  });
