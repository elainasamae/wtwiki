import { expect, test, type Page } from '@playwright/test';

const profile = (nickname: string) => ({ status: 'available', profile: {
  nickname, avatarUrl: 'https://avatars.warthunder.com/img/cardicon_24.png', level: 100,
  squadron: { tag: 'TEST', name: 'Test Squadron', url: 'https://warthunder.com/zh/community/claninfo/TEST' },
  sourceUrl: `https://warthunder.com/zh/community/userinfo/?nick=${encodeURIComponent(nickname)}`, fetchedAt: '2026-11-11T10:00:00Z',
} });
// The card stands on the replay page; /player/ reads the profile from the game servers (player-lookup.spec.ts).
async function battles(page: Page, withHistory = false) {
  const records = withHistory ? [{
    replayId: '1', startTime: 1790000000, status: 'available', outcome: 'victory',
    sortieVehiclesComplete: true, sortieVehicles: [{ id: 'f_15a', name: 'F-15A' }],
    kills: 1, airKills: 1, groundKills: 0, navalKills: 0, aiKills: 0, assists: 0, deaths: 0, score: 100,
  }] : [];
  await page.route('**/api/replays?**', route => {
    const params = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: params.get('history') === '1'
      ? { nickname: params.get('nickname'), total: records.length, since: records[0]?.startTime ?? null, battles: records }
      : { nickname: params.get('nickname'), fetchedAt: '2026-11-11T10:00:00Z', items: withHistory ? [{ id: '1', mission: '[Domination] Poland', startTime: 1790000000, duration: 600, mode: 'realistic', vehicleType: 'tank', url: 'https://warthunder.com/en/tournament/replay/1' }] : [] } });
  });
}
async function query(page: Page, nickname: string) {
  await page.getByLabel('玩家昵称', { exact: true }).fill(nickname);
  await page.getByRole('button', { name: /^查询(?:战绩)?$/ }).click();
}

/** The same in every language of the page. */
async function open(page: Page, path: string, nickname: string) {
  await page.goto(path);
  await page.locator('.replay-name input').first().fill(nickname);
  await page.locator('.replay-search button[type=submit]').click();
}

for (const path of ['/replays/']) {
  for (const width of [390, 1440]) {
    test(`official profile appears independently on ${path} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await battles(page);
      await page.route('**/api/player-profile?**', route => route.fulfill({ json: profile('Pilot@live') }));
      await page.route('https://avatars.warthunder.com/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="gray"/></svg>' }));
      await page.goto(path);
      await query(page, 'Pilot@live');
      const card = page.getByRole('region', { name: '官网公开资料' });
      await expect(card).toContainText('等级 100');
      await expect(card).toContainText('TEST · Test Squadron');
      await expect(card).toContainText('官网资料与本站保存的战绩口径不同');
      await expect(card.locator('time')).toHaveAttribute('datetime', '2026-11-11T10:00:00Z');
      await expect(card.getByRole('img')).toHaveAttribute('referrerpolicy', 'no-referrer');
      await expect(card.getByRole('link', { name: '查看官网' })).toHaveAttribute('href', /nick=Pilot%40live/);
      expect(await card.evaluate(el => el.getBoundingClientRect().right <= innerWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}

test('slow old identity cannot replace the next profile and image failures are harmless', async ({ page }) => {
  await battles(page);
  let release!: () => void;
  let started!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const requested = new Promise<void>(resolve => { started = resolve; });
  await page.route('**/api/player-profile?**', async route => {
    const name = new URL(route.request().url()).searchParams.get('nickname')!;
    if (name === 'OldPilot') { started(); await pending; }
    await route.fulfill({ json: profile(name) }).catch(() => undefined);
  });
  await page.route('https://avatars.warthunder.com/**', route => route.abort());
  await page.goto('/replays/');
  await query(page, 'OldPilot');
  await requested;
  await query(page, 'NewPilot');
  const card = page.getByRole('region', { name: '官网公开资料' });
  await expect(card).toContainText('NewPilot');
  release();
  await expect(card).toContainText('等级 100');
  await expect(card).not.toContainText('OldPilot');
  await expect(card.locator('img')).toHaveCount(0);
  await expect(card.locator('[aria-label="默认玩家头像"]')).toBeVisible();
});

for (const failure of ['unavailable', 'case-mismatch', 'empty']) {
  test(`profile ${failure} does not claim a missing player or block battle results`, async ({ page }) => {
    await battles(page, true);
    await page.route('**/api/player-profile?**', route => route.fulfill({
      status: failure === 'unavailable' ? 503 : 200,
      json: failure === 'case-mismatch' ? profile('pilot') : { status: failure === 'empty' ? 'available' : 'unavailable', profile: null, error: 'temporary' },
    }));
    await open(page, '/replays/', 'Pilot');
    // No card and no message, only the link to the official page.
    const link = page.locator('.official-profile-link');
    await expect(link.getByRole('link', { name: '查看官网' })).toHaveAttribute('href', /nick=Pilot$/);
    await expect(page.locator('.official-profile')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('不存在');
    await expect(page.locator('.replay-card')).toHaveCount(1);
  });
}

test('missing public fields stay unknown and untrusted links are not rendered', async ({ page }) => {
  await battles(page);
  const value = profile('Pilot');
  await page.route('**/api/player-profile?**', route => route.fulfill({ json: {
    ...value, profile: { ...value.profile, level: null, avatarUrl: 'https://example.com/avatar.png', squadron: null, sourceUrl: 'javascript:alert(1)' },
  } }));
  await open(page, '/replays/', 'Pilot');
  const card = page.getByRole('region', { name: '官网公开资料' });
  await expect(card).toContainText('等级 未公开');
  await expect(card).toContainText('联队 未公开');
  await expect(card.locator('img')).toHaveCount(0);
  await expect(card.getByRole('link', { name: '查看官网' })).toHaveAttribute('href', 'https://warthunder.com/zh/community/userinfo/?nick=Pilot');
});

for (const level of [0, 101]) {
  test(`rejects invalid level ${level} and private query parameters on official links`, async ({ page }) => {
    await battles(page);
    const value = profile('Pilot');
    await page.route('**/api/player-profile?**', route => route.fulfill({ json: {
      ...value, profile: { ...value.profile, level,
        avatarUrl: 'https://avatars.warthunder.com/img/cardicon_24.png?token=private',
        sourceUrl: 'https://warthunder.com/zh/community/userinfo/?nick=Pilot&token=private',
        squadron: { ...value.profile.squadron, url: 'https://warthunder.com/zh/community/claninfo/TEST?token=private' },
      },
    } }));
    await open(page, '/replays/', 'Pilot');
    const card = page.getByRole('region', { name: '官网公开资料' });
    await expect(card).toContainText('等级 未公开');
    await expect(card).toContainText('TEST');
    await expect(card.locator('img')).toHaveCount(0);
    await expect(card.locator('a')).toHaveCount(1);
    await expect(card.getByRole('link', { name: '查看官网' })).toHaveAttribute('href', 'https://warthunder.com/zh/community/userinfo/?nick=Pilot');
  });
}

test('English profile keeps the official nickname and squadron names verbatim', async ({ page }) => {
  const record = profile('全部');
  record.profile.squadron.tag = '战斗机';
  record.profile.squadron.name = '直升机';
  await battles(page, true);
  await page.route('**/api/player-profile?**', route => route.fulfill({ json: record }));
  await page.route('https://avatars.warthunder.com/**', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"/>',
  }));
  await open(page, '/en/replays/', '全部');
  const card = page.locator('.official-profile');
  await expect(card.locator('.official-profile-heading strong')).toHaveText('全部');
  await expect.soft(card.locator('img')).toHaveAttribute('alt', /^全部/);
  await expect(card.locator('.official-profile-details a')).toHaveText('战斗机 · 直升机');
  // The official pages open in the page's language, not in the Chinese one the server reads.
  await expect(card.locator('.official-profile-details a')).toHaveAttribute('href', 'https://warthunder.com/en/community/claninfo/TEST');
  await expect(card.locator('.official-profile-source a')).toHaveAttribute('href', 'https://warthunder.com/en/community/userinfo/?nick=%E5%85%A8%E9%83%A8');
});

test('a nickname with no replays at all gets no card that only says the official site failed', async ({ page }) => {
  await battles(page);
  await page.route('**/api/player-profile?**', route => route.fulfill({ status: 503, json: { status: 'unavailable', profile: null, error: 'temporary' } }));
  await page.goto('/replays/');
  await query(page, 'NoSuchPilot');
  await expect(page.locator('.replay-message')).toContainText('暂未找到该昵称的回放');
  await expect(page.locator('.official-profile')).toHaveCount(0);
});
