import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createPlayerStats, parsePlayerStats, type PlayerStats } from '../src/self-host/player-stats';

// A real answer of ThunderSkill (2026-12-27) with another name.
const sample = JSON.parse(readFileSync(new URL('./fixtures/thunderskill/sample.json', import.meta.url), 'utf8'));
type Raw = { stats: Record<string, unknown> & Record<'a' | 'r' | 's', Record<string, unknown>> };
const named = (nick: string, change: (value: Raw) => void = () => {}) => {
  const value: Raw = structuredClone(sample);
  value.stats.nick = nick;
  change(value);
  return value;
};
const missing = () => new Response('not found', { status: 404, headers: { 'Content-Type': 'text/html; charset=UTF-8' } });
const ask = (nickname: string, client = '1.1.1.1') =>
  new Request(`https://site.test/api/player-stats?${new URLSearchParams({ nickname })}`, { headers: { 'CF-Connecting-IP': client } });

function service(answer: (nick: string) => Response | Promise<Response>, options: Parameters<typeof createPlayerStats>[0] = {}) {
  const state = { calls: [] as string[], now: Date.parse('2026-12-28T00:00:00Z') };
  const stats = createPlayerStats({
    now: () => state.now,
    ...options,
    fetcher: (async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, 'https://thunderskill.com');
      const nick = decodeURIComponent(/^\/en\/stat\/([^/]+)\/export\/json$/.exec(url.pathname)![1]);
      assert.equal(init?.credentials, 'omit');
      assert.equal(init?.redirect, 'error');
      for (const name of ['Cookie', 'Authorization']) assert.equal(new Headers(init?.headers).get(name), null);
      state.calls.push(nick);
      return answer(nick);
    }) as typeof fetch,
  });
  const get = async (nickname: string, client?: string) => {
    const response = await stats.handler(ask(nickname, client));
    return { code: response.status, retry: response.headers.get('Retry-After'), body: (await response.json()) as { status: string; stale?: boolean; stats: PlayerStats | null } };
  };
  return { state, stats, get };
}

test('reads the figures of each mode', () => {
  const stats = parsePlayerStats(sample, 'SamplePilot', '2026-12-28T00:00:00.000Z')!;
  assert.deepEqual(stats.modes.arcade, {
    battles: 219, wins: 104, winRate: 47.49, previousWinRate: 47.49, deaths: 442, killsPerBattle: 3.2, previousKillsPerBattle: 3.2,
    airKillsPerBattle: 0.4, groundKillsPerBattle: 2.8, killsPerSpawn: 1.31, killsPerDeath: 1.6, previousKillsPerDeath: 1.6, efficiency: 54.11,
  });
  assert.equal(stats.modes.realistic, null, 'no battle in this mode');
  assert.equal(stats.modes.simulator?.battles, 1);
  // Unknown deaths are -1 in the export, and its kills per death are then a 0 without meaning.
  assert.equal(stats.modes.simulator?.deaths, null);
  assert.equal(stats.modes.simulator?.killsPerDeath, null);
  assert.equal(stats.rank, 'Average player');
  assert.equal(stats.updatedAt, '2018-10-12T20:57:31.000Z', 'Moscow time');
  assert.equal(stats.previousAt, null);
  assert.equal(stats.sourceUrl, 'https://thunderskill.com/en/stat/SamplePilot');
});

test('reads the shortened field names of simulator battles', () => {
  const read = (applicable: boolean) =>
    parsePlayerStats(named('A', ({ stats }) => Object.assign(stats.s, { kps: 0.8, kpapplicable: applicable })), 'A')!.modes.simulator!.killsPerSpawn;
  assert.equal(read(true), 0.8);
  assert.equal(read(false), null);
});

test('a record without battles has no figures and no date', () => {
  const empty = named('A', ({ stats }) => {
    stats.last_stat = '2026-12-28 02:01:03';
    stats.rank = 'Does not play';
    for (const mode of ['a', 'r', 's'] as const) for (const key of Object.keys(stats[mode])) stats[mode][key] = key === 'kpd' ? 0 : null;
  });
  const stats = parsePlayerStats(empty, 'A')!;
  assert.deepEqual(stats.modes, { arcade: null, realistic: null, simulator: null });
  assert.equal(stats.updatedAt, null, 'the time is the one of the first request, not of any figures');
  assert.equal(stats.rank, null);
});

test('drops impossible figures and refuses other players and formats', () => {
  const odd = parsePlayerStats(named('A', ({ stats }) => {
    Object.assign(stats.a, { win: 9999, winrate: 170, kb: '3', kd: -4, kpd: null });
    stats.last_stat = 'yesterday';
    stats.rank = '<b>x</b>';
  }), 'A')!;
  const { wins, winRate, killsPerBattle, killsPerDeath, efficiency } = odd.modes.arcade!;
  assert.deepEqual([wins, winRate, killsPerBattle, killsPerDeath, efficiency, odd.updatedAt, odd.rank], [null, null, null, null, null, null, null]);
  assert.equal(parsePlayerStats(sample, 'samplepilot'), null, 'names that differ in case are two players');
  for (const value of [null, [], {}, { stats: null }, { stats: { nick: 'A' } }, named('A', ({ stats }) => { (stats as Record<string, unknown>).r = []; })])
    assert.equal(parsePlayerStats(value, 'A'), null);
});

test('an answer is kept for hours and one request serves everybody who waits for it', async () => {
  const { state, get } = service((nick) => Response.json(named(nick)));
  const both = await Promise.all([get('A', '1.1.1.1'), get('A', '2.2.2.2')]);
  assert.deepEqual(both.map((answer) => [answer.code, answer.body.status, answer.body.stale]), [[200, 'available', false], [200, 'available', false]]);
  state.now += 5.9 * 3600_000;
  assert.equal((await get('A')).body.stats?.fetchedAt, '2026-12-28T00:00:00.000Z');
  assert.deepEqual(state.calls, ['A']);
  await get('a');
  assert.deepEqual(state.calls, ['A', 'a']);
  state.now += 0.2 * 3600_000;
  assert.equal((await get('A')).body.stats?.fetchedAt, '2026-12-28T06:06:00.000Z');
  assert.equal(state.calls.length, 3);
});

test('a player ThunderSkill does not have is an answer of its own, kept for an hour', async () => {
  const { state, get } = service(missing);
  const first = await get('popPower');
  assert.deepEqual([first.code, first.body.status, first.body.stats], [404, 'not_found', null]);
  await get('popPower');
  assert.equal(state.calls.length, 1);
  state.now += 3600_001;
  await get('popPower');
  assert.equal(state.calls.length, 2);
});

test('an outage, a refusal or a changed site never looks like a missing player', async () => {
  const cases: [string, () => Response][] = [
    ['another 404 page', () => new Response('<!DOCTYPE html><title>404 Not Found</title>', { status: 404 })],
    ['browser check', () => new Response('<title>Just a moment...</title>secret', { status: 403 })],
    ['check with status 200', () => new Response('<title>Just a moment...</title>secret')],
    ['server error', () => new Response('not found', { status: 502 })],
    ['empty reply', () => { throw new TypeError('fetch failed: secret'); }],
    ['too long', () => new Response('x'.repeat(100_001))],
    ['another player', () => Response.json(named('B'))],
  ];
  for (const [name, answer] of cases) {
    const { get } = service(answer);
    const { code, body } = await get('A');
    assert.deepEqual([code, body.status, body.stats], [503, 'unavailable', null], name);
    assert.doesNotMatch(JSON.stringify(body), /secret|moment|<|fetch failed/, name);
  }
});

test('a request ends after the timeout', async () => {
  // A plain timer keeps the test alive: the one of AbortSignal.timeout does not.
  const alive = setTimeout(() => {}, 5000);
  const stats = createPlayerStats({
    timeoutMs: 30,
    fetcher: ((_: unknown, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))) as typeof fetch,
  });
  const response = await stats.handler(ask('A'));
  clearTimeout(alive);
  assert.equal(response.status, 503);
});

test('an outage pauses all requests and shows the figures read before, marked as stale', async () => {
  let down = false;
  const { state, get } = service((nick) => (down ? new Response('', { status: 500 }) : Response.json(named(nick))));
  await get('A');
  down = true;
  state.now += 7 * 3600_000;
  const kept = await get('A');
  assert.deepEqual([kept.code, kept.body.status, kept.body.stale, kept.body.stats?.fetchedAt], [200, 'available', true, '2026-12-28T00:00:00.000Z']);
  assert.equal((await get('B')).code, 503);
  assert.deepEqual(state.calls, ['A', 'A'], 'B is not asked for during the pause');
  down = false;
  state.now += 60_001;
  assert.equal((await get('B')).code, 200);
  down = true;
  state.now += 8 * 24 * 3600_000;
  assert.equal((await get('A')).code, 503, 'not for ever');
});

test('a refusal pauses for longer, one odd name does not pause the others', async () => {
  let answer = () => new Response('', { status: 403 });
  const { state, get } = service((nick) => (nick === 'odd' ? new Response('<html>', { status: 404 }) : answer()));
  await get('odd');
  await get('A');
  assert.deepEqual(state.calls, ['odd', 'A']);
  answer = () => Response.json(named('A'));
  state.now += 9 * 60_000;
  assert.equal((await get('A')).code, 503);
  state.now += 61_000;
  assert.equal((await get('A')).code, 200);
  answer = () => new Response('', { status: 429, headers: { 'Retry-After': '1800' } });
  await get('B');
  state.now += 29 * 60_000;
  await get('B');
  assert.equal(state.calls.length, 4);
});

test('new names are limited per visitor and for all together, kept answers are not', async () => {
  const { state, get } = service((nick) => Response.json(named(nick)), { perClient: 2, perMinute: 3 });
  for (const nick of ['A', 'B']) assert.equal((await get(nick)).code, 200);
  const limited = await get('C');
  assert.deepEqual([limited.code, limited.retry, limited.body.status], [429, '60', 'busy']);
  assert.equal((await get('A')).code, 200, 'kept');
  assert.equal((await get('C', '2.2.2.2')).code, 200);
  assert.equal((await get('D', '3.3.3.3')).code, 429, 'all visitors together');
  state.now += 60_000;
  assert.equal((await get('D')).code, 200);
  assert.deepEqual(state.calls, ['A', 'B', 'C', 'D']);
});

test('few requests run at the same time', async () => {
  const waiting: (() => void)[] = [];
  const { state, get } = service((nick) => new Promise((resolve) => waiting.push(() => resolve(Response.json(named(nick))))), { concurrent: 2 });
  const open = [get('A'), get('B')];
  assert.equal((await get('C')).code, 429);
  waiting.forEach((finish) => finish());
  assert.deepEqual((await Promise.all(open)).map((answer) => answer.code), [200, 200]);
  assert.deepEqual(state.calls, ['A', 'B']);
});

test('refuses names that cannot be asked for and other methods', async () => {
  const { state, get, stats } = service((nick) => Response.json(named(nick)));
  for (const nick of ['', '   ', '..', 'a/b', 'a\\b', 'a\u0007b', 'x'.repeat(65)]) assert.equal((await get(nick)).code, 400, nick);
  assert.equal((await stats.handler(new Request('https://site.test/api/player-stats?nickname=A', { method: 'POST' }))).status, 405);
  assert.deepEqual(state.calls, []);
  assert.equal((await get(' A&nick=b #1? ')).code, 200);
  assert.deepEqual(state.calls, ['A&nick=b #1?']);
});
