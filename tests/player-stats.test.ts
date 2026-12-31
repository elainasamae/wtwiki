import assert from 'node:assert/strict';
import test from 'node:test';
import { createGaijinAccount, type GaijinAccountEnv } from '../src/self-host/gaijin-account';
import { decodeDataBlock } from '../src/self-host/data-block';
import { createPlayerStats, parsePlayerStats, type PlayerStats } from '../src/self-host/player-stats';
import { bbf3, fat, type Block } from './helpers/data-block';
import { createGaijin, jwt, profile, refusal } from './helpers/gaijin';
import { playerAccounts, playerCookie } from './helpers/player-session';

const MINUTE = 60_000, DAY = 86400_000;
const LOGIN: GaijinAccountEnv = { WT_GAIJIN_EMAIL: 'service@example.test', WT_GAIJIN_PASSWORD: 'secret-password' };
const at = '2026-12-28T00:00:00.000Z';
const read = (block: Block, card?: Block) =>
  parsePlayerStats(decodeDataBlock(fat(block)), { uid: '1001', nickname: 'popPower' }, card && decodeDataBlock(fat(card)), at);

type Options = Parameters<typeof createGaijin>[0] & { env?: GaijinAccountEnv; limits?: Parameters<typeof createPlayerStats>[0] };
function service({ env = LOGIN, limits, ...gaijinOptions }: Options = {}) {
  const state = { now: Date.parse(at), logs: [] as string[] };
  const now = () => state.now, log = (line: string) => state.logs.push(line);
  const gaijin = createGaijin({ now, ...gaijinOptions });
  const stats = createPlayerStats({ fetcher: gaijin.fetcher, now, log, account: createGaijinAccount({ env, fetcher: gaijin.fetcher, now, log }), ...limits });
  const send = async (answer: Promise<Response>) => {
    const response = await answer;
    return { code: response.status, retry: response.headers.get('Retry-After'), cache: response.headers.get('Cache-Control'),
      body: (await response.json()) as { status: string; stale?: boolean; stats?: PlayerStats; similar?: string[]; names?: string[]; error?: string } };
  };
  const accounts = playerAccounts();
  const request = (path: string, client: string, method = 'GET') => new Request(`https://site.test${path}`, { method, headers: { 'CF-Connecting-IP': client, Cookie: playerCookie } });
  return { state, gaijin, stats,
    get: (nickname: string, client = '1.1.1.1') => send(stats.handler(request(`/api/player-stats?${new URLSearchParams({ nickname })}`, client), accounts)),
    search: (prefix: string, client = '1.1.1.1') => send(stats.search(request(`/api/player-search?${new URLSearchParams({ prefix })}`, client), accounts)),
    post: (path: 'handler' | 'search') => send(stats[path](request('/api/x?nickname=popPower&prefix=pop', '1', 'POST'), accounts)) };
}

test('only the fixed admin can query or read cached results, even with a program key', async () => {
  const { stats, gaijin, get, search } = service();
  async function checkDenied() {
    for (const [accounts, cookie] of [
      [playerAccounts(), ''],
      [playerAccounts(), `__Host-wt_session=${'b'.repeat(64)}`],
      [playerAccounts('member', 'member'), playerCookie],
      [playerAccounts('admin', 'editor'), playerCookie],
      [playerAccounts('another-admin'), playerCookie],
      [{}, playerCookie],
    ] as const) {
      for (const [handle, path] of [[stats.handler, 'player-stats?nickname=popPower'], [stats.search, 'player-search?prefix=pop']] as const) {
        const headers = { Cookie: cookie, 'X-API-Key': 'fixture-key', 'Sec-Fetch-Site': 'same-origin' };
        const response = await handle(new Request(`https://site.test/api/${path}`, { headers }), accounts);
        assert.equal(response.status, 403);
        assert.equal(response.headers.get('Cache-Control'), 'no-store');
        assert.deepEqual(await response.json(), { error: '无权访问。' });
      }
    }
  }
  await checkDenied();
  assert.equal(gaijin.asked.length, 0);
  assert.equal((await get('popPower')).code, 200);
  assert.equal((await search('pop')).code, 200);
  const calls = gaijin.asked.length;
  await checkDenied();
  assert.equal(gaijin.asked.length, calls);
});

test('the fixed admin can query popPower using only the configured mock JWT', async () => {
  const token = jwt(Date.parse(at) + 2 * DAY);
  const { gaijin, get, state } = service({ env: { WT_GAIJIN_JWT: token } });
  const { code, body } = await get('popPower');
  assert.equal(code, 200);
  assert.equal(body.status, 'available');
  assert.deepEqual([body.stats?.nickname, body.stats?.uid, body.stats?.level, body.stats?.modes.realistic?.battles],
    ['popPower', '1001', 20, 1000]);
  assert.deepEqual(body.stats, read(profile('popPower', '1001'), { pilotIcon: 'cardicon_77' }));
  assert.deepEqual(gaijin.asked.map(({ service }) => service).sort(), ['card', 'nick', 'profile']);
  assert.ok(gaijin.asked.every((call) => call.token === token));
  assert.deepEqual(gaijin.errors, []);
  assert.ok(!JSON.stringify([body, state.logs]).includes(token));
});

test('reads identity, modes, vehicle classes and nations of a profile', () => {
  const stats = read(profile('popPower', '1001'), { pilotIcon: 'cardicon_77' })!;
  assert.deepEqual({ ...stats, modes: null }, {
    uid: '1001', nickname: 'popPower', level: 20, title: 'title_flying_ace', avatarUrl: 'https://avatars.warthunder.com/img/cardicon_77.png',
    squadron: { tag: '╂TEST╂', name: 'Test Squadron' }, registeredAt: '2014-05-13T16:53:20.000Z', modes: null,
    nations: [{ country: 'ussr', vehicles: 120, elite: 30 }, { country: 'usa', vehicles: 40, elite: 7 }], fetchedAt: at,
  });
  assert.deepEqual(stats.modes.arcade, {
    battles: 200, wins: 110, winRate: 55.00000000000001, respawns: 390, playSeconds: 43_200, airKills: 253, groundKills: 160, navalKills: 0,
    deaths: 310, // The sum over the vehicles: this profile has no arcade record in the leaderboard.
    branches: {
      air: { respawns: 300, playSeconds: 36_000, airKills: 250, groundKills: 40, navalKills: 0 },
      ground: { respawns: 90, playSeconds: 7200, airKills: 3, groundKills: 120, navalKills: 0 },
    },
  });
  const realistic = stats.modes.realistic!;
  assert.deepEqual([realistic.battles, realistic.wins, realistic.winRate, realistic.deaths], [1000, 480, 48, 2222]);
  assert.deepEqual(realistic.branches.naval, { respawns: 12, playSeconds: 3600, airKills: 2, groundKills: 0, navalKills: 15 });
  assert.equal(realistic.branches.helicopter?.playSeconds, 1800);
  assert.equal(realistic.airKills, 628, 'kills of AI units under names of their own are not added');
  assert.equal(stats.modes.simulator, null, 'no battle in this mode');
});

test('neither penalties nor the last login leave the server', () => {
  const text = JSON.stringify(read(profile('popPower', '1001', { penaltyStatus: 'BAN' })));
  assert.doesNotMatch(text, /BAN|penalty|lastDay|1798300000|2026-12-26/);
});

test('a profile without squadron, title, picture, battles and vehicles is still a player', () => {
  const stats = read({ userid: '1001', nick: 'popPower', exp: 0, title: '' })!;
  assert.deepEqual(stats, { uid: '1001', nickname: 'popPower', level: null, title: null, avatarUrl: null, squadron: null, registeredAt: null,
    modes: { arcade: null, realistic: null, simulator: null }, nations: [], fetchedAt: at });
});

test('figures of the mode itself come before the sum of its classes', () => {
  const stats = read({ nick: 'popPower', summary: { pvp_played: { realistic: { missionsComplete: 10, victories: 12, air_kills: 77, fighter: { air_kills: 5, timePlayed: 60 } } } } })!;
  assert.equal(stats.modes.realistic?.airKills, 77);
  assert.equal(stats.modes.realistic?.wins, 10, 'never more wins than battles');
  assert.equal(stats.modes.realistic?.deaths, null, 'no source of deaths is not zero deaths');
});

test('levels start at the experience of the game’s table; large counters come as text', () => {
  const level = (exp: number | bigint) => read(profile('popPower', '1001', { exp }))!.level;
  assert.deepEqual([499, 500, 1799, 1800, 14_482_499, 14_482_500, 5_000_000_000n].map(level), [null, 1, 1, 2, 99, 100, 100]);
});

test('registration given as days, an answer wrapped in a block, and BBF3 are read as well', () => {
  assert.equal(read(profile('popPower', '1001', { registerDay: 16_203 }))!.registeredAt, '2014-05-13T00:00:00.000Z');
  assert.equal(read(profile('popPower', '1001', { registerDay: 1 }))!.registeredAt, null);
  assert.equal(read({ root: profile('popPower', '1001') })!.modes.arcade?.battles, 200);
  assert.equal(parsePlayerStats(decodeDataBlock(bbf3(profile('popPower', '1001'))), { uid: '1001', nickname: 'popPower' })!.modes.arcade?.battles, 200);
});

test('another player’s profile, or a block that is none, is refused; odd names of pictures and titles are left out', () => {
  assert.equal(read(profile('Other', '1002')), null);
  assert.equal(read({ error: 'x' }), null);
  const odd = read(profile('popPower', '1001', { icon: '../../evil', title: '<b>' }))!;
  assert.deepEqual([odd.avatarUrl, odd.title], [null, null]);
});

test('any nickname is found at the moment of the question, with one login for all', async () => {
  const { gaijin, get } = service();
  const [one, two] = await Promise.all([get('popPower'), get('Pilot@live')]);
  assert.equal(one.code, 200);
  assert.equal(one.cache, 'no-store');
  assert.deepEqual([one.body.status, one.body.stale, one.body.stats?.uid, one.body.stats?.nickname], ['available', false, '1001', 'popPower']);
  assert.equal(two.body.stats?.uid, '1004');
  assert.equal(gaijin.count('login'), 1);
  assert.deepEqual(gaijin.errors, []);
  assert.equal(new Set(gaijin.asked.filter((asked) => asked.service !== 'login').map((asked) => asked.token)).size, 1);
});

test('names that differ in case are two players; the other one is offered', async () => {
  const { get } = service();
  assert.equal((await get('poppower')).body.stats?.uid, '1002');
  const missing = await get('POPPOWER');
  assert.equal(missing.code, 404);
  assert.deepEqual([missing.body.status, missing.body.similar], ['not_found', ['popPower', 'poppower']]);
  assert.deepEqual((await get('Nobody_here')).body.similar, []);
});

test('an account without a game profile is told apart from a missing player', async () => {
  for (const code of ['DECLINE_TO_CREATE_NEW_PROFILE', 'OBSOLETE_USER_PROFILE']) {
    const { get } = service({ answer: ({ service: name }) => (name === 'profile' ? refusal(code) : undefined) });
    const { code: status, body } = await get('popPower');
    assert.deepEqual([status, body.status], [404, 'no_profile']);
  }
});

test('only the fixed admin sees the 503 when the service account is not configured', async () => {
  const { gaijin, get, search, stats } = service({ env: {} });
  for (const handle of [stats.handler, stats.search]) {
    const denied = await handle(new Request('https://site.test/api/x?nickname=popPower&prefix=pop'), playerAccounts());
    assert.equal(denied.status, 403);
    assert.deepEqual(await denied.json(), { error: '无权访问。' });
  }
  for (const { code, body } of [await get('popPower'), await search('pop')]) {
    assert.deepEqual([code, body.status], [503, 'not_configured']);
    assert.match(body.error!, /尚未配置/);
  }
  assert.equal(gaijin.asked.length, 0);
});

test('corrupt or expired JWT-only config reports not_configured without request log noise', async () => {
  const expiredToken = jwt(Date.parse(at) - MINUTE, 'expired');
  for (const [token, event] of [['bad-jwt-secret', /jwt_unreadable/], [expiredToken, /jwt_expired/]] as const) {
    const { gaijin, get, search, state } = service({ env: { WT_GAIJIN_JWT: token } });
    for (const result of [await get('popPower'), await search('pop')]) {
      assert.deepEqual([result.code, result.body.status], [503, 'not_configured']);
    }
    const logs = state.logs.join('\n');
    assert.match(logs, event);
    assert.doesNotMatch(logs, /player_lookup_failed|NO_JWT/);
    assert.ok(!logs.includes(token));
    assert.equal(gaijin.asked.length, 0);
  }
  const activeToken = jwt(Date.parse(at) + MINUTE, 'active');
  const expiring = service({ env: { WT_GAIJIN_JWT: activeToken } });
  assert.equal((await expiring.get('popPower')).code, 200);
  expiring.state.now += 2 * MINUTE;
  const afterExpiry = await expiring.get('poppower');
  assert.deepEqual([afterExpiry.code, afterExpiry.body.status], [503, 'not_configured']);
  assert.doesNotMatch(expiring.state.logs.join('\n'), /player_lookup_failed|NO_JWT/);
});

test('market and profile reads share one early renewal without looping on short grants', async () => {
  let now = Date.parse(at), calls = 0;
  const account = createGaijinAccount({
    env: LOGIN, now: () => now, log: () => {}, renewBeforeMs: 2 * DAY,
    fetcher: async () => {
      calls++;
      return Response.json({ status: 'OK', jwt: jwt(now + (calls === 1 ? 30 : 1) * DAY, 'service' + calls) });
    },
  });
  const first = await account.token();
  assert.ok(first);
  now += 28 * DAY - MINUTE;
  assert.equal(await account.token(), first);
  now += MINUTE;
  const [market, profile] = await Promise.all([account.token(), account.token()]);
  assert.ok(market && market !== first);
  assert.equal(market, profile);
  now += 15 * MINUTE;
  assert.equal(await account.token(), market);
  assert.equal(calls, 2);
});

test('a refused login is no missing player and is not tried again at once', async () => {
  const { gaijin, get, state } = service({ answer: ({ service: name }) => (name === 'login' ? Response.json({ status: 'ERROR', error: 'IP_ADDRESS_FORBIDDEN' }) : undefined) });
  for (const nick of ['popPower', 'poppower', 'popPower2']) assert.deepEqual([(await get(nick)).code, (await get(nick)).body.status], [503, 'unavailable']);
  assert.equal(gaijin.count('login'), 1);
  assert.equal(gaijin.asked.length, 1);
  assert.ok(!state.logs.join().includes('secret-password'));
});

test('an expired JWT is replaced within the same question', async () => {
  const { gaijin, get, state } = service({ env: { ...LOGIN, WT_GAIJIN_JWT: jwt(Date.parse(at) + 20 * DAY, 'old') }, answer: ({ token, service: name }) =>
    (name === 'profile' || name === 'card' || name === 'search') && token === jwt(Date.parse(at) + 20 * DAY, 'old') ? refusal('TOKEN_EXPIRED') : undefined });
  state.now += MINUTE * 11;
  assert.equal((await get('popPower')).code, 200);
  assert.equal(gaijin.count('login'), 1);
});

test('a JWT refused again after the login ends the question', async () => {
  const { gaijin, get } = service({ answer: ({ service: name }) => (name === 'profile' || name === 'card' ? refusal('INVALID_TOKEN') : undefined) });
  assert.equal((await get('popPower')).body.status, 'unavailable');
  assert.ok(gaijin.count('login') <= 2);
  assert.ok(gaijin.count('profile') <= 2);
});

test('the search stands in for a nick server that refuses, without a new login', async () => {
  const { gaijin, get, state } = service({ answer: ({ service: name }) => (name === 'nick' ? Response.json({ status: 'ERROR', err: 'user isn\'t authorized' }, { status: 403 }) : undefined) });
  assert.equal((await get('popPower')).body.stats?.uid, '1001');
  assert.equal((await get('Nobody_here')).body.status, 'not_found');
  assert.deepEqual([gaijin.count('login'), gaijin.count('nick')], [1, 1], 'the nick server is left alone for a while');
  state.now += 5 * MINUTE;
  await get('poppower');
  assert.equal(gaijin.count('nick'), 2);
});

test('a full list of names never makes a player missing', async () => {
  const players = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [String(5000 + index), `Ace_${index}`]));
  const broken = service({ players, answer: ({ service: name }) => (name === 'nick' ? new Response('', { status: 502 }) : undefined) });
  assert.equal((await broken.get('Ace_')).body.status, 'unavailable');
  const working = service({ players });
  assert.equal((await working.get('Ace_')).body.status, 'not_found', 'the nick server knows');
});

test('another host answers for a failing one, and a card that fails costs nothing', async () => {
  let down = '';
  const { gaijin, get } = service({ answer: ({ service: name, host }) => {
    if (name === 'card') return new Response('', { status: 500 });
    if (name !== 'profile') return undefined;
    down ||= host;
    return host === down ? Promise.reject(new TypeError('fetch failed')) : undefined;
  } });
  const { code, body } = await get('popPower');
  assert.equal(code, 200);
  assert.equal(body.stats?.avatarUrl, 'https://avatars.warthunder.com/img/cardicon_24.png', 'the picture of the profile');
  assert.equal(new Set(gaijin.asked.filter((asked) => asked.service === 'profile').map((asked) => asked.host)).size, 2);
});

test('answers are kept for half an hour, missing names for five minutes', async () => {
  const { gaijin, get, state } = service();
  await Promise.all([get('popPower'), get('popPower', '2.2.2.2')]);
  await get('popPower');
  assert.equal(gaijin.count('profile'), 1);
  state.now += 30 * MINUTE;
  assert.equal((await get('popPower')).body.stats?.fetchedAt, '2026-12-28T00:30:00.000Z');
  assert.equal(gaijin.count('profile'), 2);
  await get('Nobody_here');
  await get('Nobody_here');
  assert.equal(gaijin.asked.filter((asked) => asked.about === 'Nobody_here' && asked.service === 'nick').length, 1);
  state.now += 5 * MINUTE;
  await get('Nobody_here');
  assert.equal(gaijin.asked.filter((asked) => asked.about === 'Nobody_here' && asked.service === 'nick').length, 2);
});

test('during an outage figures of the last day are shown as stale, and new names fail fast', async () => {
  let down = false;
  const { gaijin, get, state } = service({ answer: ({ service: name }) => (down && name !== 'login' ? Promise.reject(new TypeError('fetch failed')) : undefined) });
  await get('popPower');
  down = true;
  state.now += 31 * MINUTE;
  const kept = await get('popPower');
  assert.deepEqual([kept.code, kept.body.stale, kept.body.stats?.fetchedAt], [200, true, at]);
  const asked = gaijin.asked.length;
  assert.deepEqual([(await get('poppower')).code, (await get('popPower2')).body.status], [503, 'unavailable']);
  assert.equal(gaijin.asked.length, asked, 'nobody waits for a service that has just failed');
  state.now += DAY;
  assert.equal((await get('popPower')).body.status, 'unavailable', 'older figures are not passed off as current');
  down = false;
  state.now += MINUTE;
  assert.equal((await get('popPower')).body.stale, false);
});

for (const [status, minutes] of [[429, 5], [403, 5]] as const)
  test(`HTTP ${status} of the game servers pauses all questions`, async () => {
    let refuses = true;
    const { gaijin, get, state } = service({ answer: ({ service: name }) => (refuses && name === 'profile' ? new Response('no', { status }) : undefined) });
    assert.equal((await get('popPower')).body.status, 'unavailable');
    refuses = false;
    const asked = gaijin.asked.length;
    state.now += minutes * MINUTE - 1000;
    assert.equal((await get('poppower')).body.status, 'unavailable');
    assert.equal(gaijin.asked.length, asked);
    state.now += 1000;
    assert.equal((await get('poppower')).code, 200);
  });

test('a visitor and all visitors together have a limit; answers kept here are free', async () => {
  const { get, state } = service({ limits: { perClient: 2, perMinute: 3 } });
  await get('popPower');
  await get('poppower');
  const third = await get('popPower2');
  assert.deepEqual([third.code, third.body.status, third.retry], [429, 'busy', '60']);
  assert.equal((await get('popPower')).code, 200);
  assert.equal((await get('popPower2', '2.2.2.2')).code, 200);
  assert.equal((await get('Pilot@live', '3.3.3.3')).code, 429, 'the limit of the service account');
  state.now += MINUTE;
  assert.equal((await get('Pilot@live', '3.3.3.3')).code, 200);
});

test('a prefix finds names in any case, the shortest first', async () => {
  const { gaijin, search } = service();
  const { code, body } = await search('POP');
  assert.equal(code, 200);
  assert.deepEqual(body.names, ['popPower', 'poppower', 'popPower2']);
  await search('pop');
  assert.equal(gaijin.count('search'), 1, 'the case of the letters does not matter');
  assert.deepEqual((await search('zz')).body.names, []);
  assert.deepEqual(gaijin.errors, []);
});

test('suggestions have a limit of their own and never take the lookups with them', async () => {
  const { get, search } = service({ limits: { searchesPerClient: 2 } });
  await search('po');
  await search('pi');
  assert.equal((await search('zz')).code, 429);
  assert.equal((await search('po')).code, 200);
  assert.equal((await get('popPower')).code, 200);
});

test('a complete broader prefix cache is reused without spending quota or upstream calls', async () => {
  const { gaijin, search } = service({ limits: { searchesPerClient: 1 } });
  const broader = await search('po');
  assert.deepEqual([broader.code, broader.body.names], [200, ['popPower', 'poppower', 'popPower2']]);
  const narrower = await search('popp');
  assert.deepEqual([narrower.code, narrower.body.names], [200, ['popPower', 'poppower', 'popPower2']]);
  const empty = await search('popz');
  assert.deepEqual([empty.code, empty.body.names], [200, []]);
  assert.equal(gaijin.count('search'), 1);

  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(2000 + i), `ace_${i}`]));
  const saturated = service({ players: many, limits: { searchesPerClient: 2 } });
  await saturated.search('ac');
  assert.equal((await saturated.search('ace_1')).code, 200);
  assert.equal(saturated.gaijin.count('search'), 2, 'truncated broader cache is not reused');
});

test('search and lookup share the concurrency cap without breaking dedupe', async () => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const { gaijin, get, search } = service({
    limits: { concurrent: 1, searchesPerClient: 2 },
    answer: ({ service: name, about }) =>
      name === 'search' && about === 'pop'
        ? gate.then(() => Response.json({ 1001: 'popPower', 1002: 'poppower', 1003: 'popPower2' }))
        : undefined,
  });
  const first = search('pop');
  const duplicate = search('POP');
  await new Promise((resolve) => setTimeout(resolve, 10));
  const excessSearch = await search('zz');
  const excessLookup = await get('Pilot@live');
  assert.deepEqual([excessSearch.code, excessSearch.body.status, excessSearch.retry], [429, 'busy', '2']);
  assert.deepEqual([excessLookup.code, excessLookup.body.status, excessLookup.retry], [429, 'busy', '2']);
  release();
  const [one, two] = await Promise.all([first, duplicate]);
  assert.deepEqual([one.code, two.code], [200, 200]);
  assert.deepEqual(one.body.names, ['popPower', 'poppower', 'popPower2']);
  assert.deepEqual(two.body.names, one.body.names);
  assert.equal(gaijin.count('search'), 1, 'duplicate in-flight search is merged');
  assert.equal((await search('zz')).code, 200, 'slot is released and concurrency rejection did not consume quota');
});

test('an active lookup blocks excess uncached searches under the shared cap', async () => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const { get, search } = service({
    limits: { concurrent: 1 },
    answer: ({ service: name, about }) =>
      name === 'profile' && about === '1004'
        ? gate.then(() => new Response(fat(profile('Pilot@live', '1004'))))
        : undefined,
  });
  const active = get('Pilot@live');
  await new Promise((resolve) => setTimeout(resolve, 10));
  const blocked = await search('zz');
  assert.deepEqual([blocked.code, blocked.body.status, blocked.retry], [429, 'busy', '2']);
  release();
  assert.equal((await active).code, 200);
  assert.equal((await search('zz')).code, 200);
});

test('an error of the search is no empty list', async () => {
  for (const answer of [
    () => refusal('BAD_ACTION'),
    () => new Response('<html>', { status: 200 }),
    () => new Response('', { status: 503 }),
    () => Response.json({ error: 'rate limited' }),
    () => Response.json({ status: 'ERROR', message: 'boom' }),
    () => Response.json({ result: {} }),
    () => Response.json([]),
    () => Response.json(null),
    () => Response.json('error'),
    () => Response.json({ 1001: null }),
    () => Response.json({ 1001: { nick: 'popPower' } }),
    () => Response.json({ 1001: '' }),
    () => Response.json({ 1001: 'popPower', error: 'partial' }),
  ]) {
    const { search } = service({ answer: ({ service: name }) => (name === 'search' ? answer() : undefined) });
    const result = await search('pop');
    assert.deepEqual([result.code, result.body.status], [503, 'unavailable']);
  }
});

test('malformed upstream 200 JSON is never cached as not_found', async () => {
  let malformed = true;
  const { gaijin, get, search, state } = service({
    answer: ({ service: name }) => (malformed && name === 'search' ? Response.json({ error: 'temporary' }) : undefined),
  });
  const firstSearch = await search('Nobody_here');
  assert.deepEqual([firstSearch.code, firstSearch.body.status], [503, 'unavailable']);
  const firstLookup = await get('Nobody_here');
  assert.deepEqual([firstLookup.code, firstLookup.body.status], [503, 'unavailable']);
  assert.match(state.logs.join('\n'), /UNREADABLE_NAMES/);
  malformed = false;
  const secondSearch = await search('Nobody_here');
  assert.deepEqual([secondSearch.code, secondSearch.body.status, secondSearch.body.names], [200, 'available', []]);
  const secondLookup = await get('Nobody_here');
  assert.deepEqual([secondLookup.code, secondLookup.body.status], [404, 'not_found']);
  assert.ok(gaijin.count('search') >= 2, 'malformed answer was not cached');
});

test('malformed nick server 200 responses count as unknown and keep TOO_MANY_NAMES protection', async () => {
  const players = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [String(5000 + index), `Ace_${index}`]));
  for (const payload of [
    { status: 'OK', result: null },
    { status: 'OK', result: [] },
    { status: 'OK', result: { Ace_: null } },
    { status: 'OK', result: { Ace_: 0 } },
    { status: 'OK', result: { error: 'bad' } },
    null,
    [],
  ]) {
    const { get, state } = service({
      players,
      answer: ({ service: name }) => (name === 'nick' ? Response.json(payload) : undefined),
    });
    const result = await get('Ace_');
    assert.deepEqual([result.code, result.body.status], [503, 'unavailable'], JSON.stringify(payload));
    assert.match(state.logs.join('\n'), /UNREADABLE_NICK/);
    assert.match(state.logs.join('\n'), /TOO_MANY_NAMES/);
  }
});

test('questions without a usable name and other methods are refused before any request', async () => {
  const { gaijin, get, search, post } = service();
  for (const nick of ['', '  ', 'a\u0000b', 'x'.repeat(65)]) assert.equal((await get(nick)).code, 400);
  for (const prefix of ['', 'p', 'x'.repeat(65)]) assert.equal((await search(prefix)).code, 400);
  for (const path of ['handler', 'search'] as const) assert.equal((await post(path)).code, 405);
  assert.equal(gaijin.asked.length, 0);
});

test('the log holds codes only, no names and nothing of the account', async () => {
  const { get, state } = service({ answer: ({ service: name }) => (name === 'profile' ? new Response('popPower secret', { status: 500 }) : undefined) });
  await get('popPower');
  const text = state.logs.join('\n');
  assert.match(text, /player_lookup_failed/);
  assert.doesNotMatch(text, /popPower|secret|service@example|eyJ/);
});
