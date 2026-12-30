import { expect, test } from '@playwright/test';

const COUNT = 60;
const now = Math.floor(Date.now() / 1000);
const item = (i: number) => ({
  id: String(1000 + i),
  mission: '[Operation] Denmark',
  startTime: now - i * 2400,
  duration: 600,
  mode: 'realistic',
  vehicleType: 'aircraft',
  url: `https://warthunder.com/en/tournament/replay/${1000 + i}`,
});
const score = (i: number, complete: boolean) => ({
  status: 'available',
  replayId: String(1000 + i),
  userId: '1',
  gameVersion: '2.63',
  kills: i % 5,
  airKills: i % 5,
  groundKills: 0,
  navalKills: 0,
  aiKills: 0,
  assists: 0,
  deaths: 1,
  score: 900 + i,
  captures: 0,
  teamRank: 1,
  teamPlayers: 16,
  outcome: complete ? 'victory' : undefined,
  detailsPending: !complete,
  sortieVehicles: complete ? [{ id: 'f_15a', name: 'F-15A' }] : [],
  sortieVehiclesComplete: complete,
  vehicleStats: { complete: true, vehicles: [] },
});

test('letters in the form and completed battles leave the other cards alone', async ({ page }) => {
  const value = {
    nickname: 'popPower',
    fetchedAt: new Date().toISOString(),
    items: Array.from({ length: COUNT }, (_, i) => item(i)),
    battlePerformances: Array.from({ length: COUNT }, (_, i) => score(i, false)),
  };
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
  await page.route('**/api/player-profile?**', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/replays?**', (route) => route.fulfill({ json: { nickname: 'popPower', battles: [] } }));
  // The answer to the query stays open; the test sends its lines.
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = (url, init) => {
      const address = String(url);
      if (!address.includes('/api/replays?') || /history=|timeline=/.test(address)) return real(url, init);
      const body = new ReadableStream({
        start(controller) {
          const text = new TextEncoder();
          Object.assign(window, {
            send: (line: unknown) => controller.enqueue(text.encode(JSON.stringify(line) + '\n')),
            end: () => controller.close(),
          });
        },
      });
      return Promise.resolve(new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } }));
    };
  });
  const send = (line: unknown) => page.evaluate((line) => (window as unknown as { send(line: unknown): void }).send(line), line);
  // A link with a nickname asks by itself.
  await page.goto('/replays/?nickname=popPower&limit=100&performance=1');
  await page.waitForFunction(() => 'send' in window);
  await send({ type: 'result', phase: 'stats', loaded: COUNT, total: COUNT, value });
  const cards = page.locator('.replay-card');
  await expect(cards).toHaveCount(COUNT);
  await expect(cards.nth(7)).toContainText('胜负读取中…');

  await send({ type: 'patch', phase: 'details', loaded: 1, total: COUNT, item: item(7), performance: score(7, true) });
  await expect(cards.nth(7).locator('.replay-outcome')).toHaveText('胜利');
  await expect(cards.nth(7).locator('.replay-sortie-vehicle')).toHaveText('F-15A');
  await expect(cards.nth(8)).toContainText('胜负读取中…');

  // Every drawing of a card writes its date. None of them is written for a letter in the form.
  await page.evaluate(() => {
    const format = Intl.DateTimeFormat.prototype;
    const { get } = Object.getOwnPropertyDescriptor(format, 'format')!;
    Object.assign(window, { written: 0 });
    Object.defineProperty(format, 'format', {
      configurable: true,
      get() {
        (window as unknown as { written: number }).written++;
        return get!.call(this);
      },
    });
  });
  const written = () => page.evaluate(() => (window as unknown as { written: number }).written);
  const name = page.getByRole('combobox', { name: '玩家昵称' });
  await name.fill('popPower2');
  await expect(name).toHaveValue('popPower2');
  expect(await written()).toBeLessThan(COUNT / 4);
  await send({ type: 'patch', phase: 'details', loaded: 2, total: COUNT, item: item(8), performance: score(8, true) });
  await expect(cards.nth(8).locator('.replay-outcome')).toHaveText('胜利');
  expect(await written()).toBeLessThan(COUNT / 2);

  await send({ type: 'done', value: { ...value, battlePerformances: value.items.map((_, i) => score(i, true)) } });
  await page.evaluate(() => (window as unknown as { end(): void }).end());
  await expect(page.locator('.replay-outcome', { hasText: '胜利' })).toHaveCount(COUNT);
  await expect(page.locator('#replay-vehicle-options option')).toHaveCount(1);
});
