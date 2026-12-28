import assert from 'node:assert/strict';
import test from 'node:test';
import { createGaijinAccount, readJwt, type GaijinAccountEnv } from '../src/self-host/gaijin-account';
import { createGaijin, jwt } from './helpers/gaijin';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const LOGIN: GaijinAccountEnv = { WT_GAIJIN_EMAIL: 'service@example.test', WT_GAIJIN_PASSWORD: 'pass & word=1' };

function setup(env: GaijinAccountEnv = LOGIN, answer?: () => Response | Promise<Response> | undefined) {
  const state = { now: Date.parse('2026-12-28T00:00:00Z'), logs: [] as string[] };
  const gaijin = createGaijin({ now: () => state.now, answer });
  const account = createGaijinAccount({ env, fetcher: gaijin.fetcher, now: () => state.now, log: (line) => state.logs.push(line) });
  return { state, gaijin, account, logins: () => gaijin.count('login') };
}

test('one login serves every question until shortly before the JWT runs out', async () => {
  const { state, account, logins, gaijin } = setup();
  assert.equal(account.configured, true);
  const tokens = await Promise.all(Array.from({ length: 20 }, () => account.token()));
  assert.equal(new Set(tokens).size, 1);
  assert.equal(logins(), 1, 'questions at the same time share the login');
  state.now += 29 * DAY;
  assert.equal(await account.token(), tokens[0]);
  state.now += DAY - HOUR / 2;
  assert.notEqual(await account.token(), tokens[0]);
  assert.equal(logins(), 2);
  assert.deepEqual(gaijin.errors, []);
});

test('the login form carries the account exactly as configured', async () => {
  let form = new URLSearchParams();
  const account = createGaijinAccount({ env: LOGIN, log: () => {}, fetcher: (async (_, init) => {
    form = new URLSearchParams(String(init!.body));
    return Response.json({ status: 'OK', jwt: jwt(Date.now() + DAY) });
  }) as typeof fetch });
  assert.ok(await account.token());
  assert.deepEqual([form.get('login'), form.get('password')], ['service@example.test', 'pass & word=1']);
});

test('without account variables nothing is configured and nobody is asked', async () => {
  for (const env of [{}, { WT_GAIJIN_EMAIL: 'a@example.test' }, { WT_GAIJIN_PASSWORD: 'x' }, { WT_GAIJIN_JWT: '  ' }]) {
    const { account, gaijin } = setup(env);
    assert.equal(account.configured, false);
    assert.equal(await account.token(), null);
    assert.equal(gaijin.asked.length, 0);
  }
});

test('a ready JWT needs no login; after its end the account logs in, if there is one', async () => {
  const start = Date.parse('2026-12-28T00:00:00Z'), ready = jwt(start + 2 * DAY);
  const alone = setup({ WT_GAIJIN_JWT: ` ${ready}\n` });
  assert.equal(await alone.account.token(), ready);
  alone.state.now += 2 * DAY + 1;
  assert.equal(await alone.account.token(), null);
  assert.equal(alone.logins(), 0);

  const both = setup({ ...LOGIN, WT_GAIJIN_JWT: ready });
  assert.equal(await both.account.token(), ready);
  assert.equal(both.logins(), 0);
  both.state.now += 2 * DAY;
  assert.notEqual(await both.account.token(), ready);
  assert.equal(both.logins(), 1);

  const broken = setup({ WT_GAIJIN_JWT: 'not-a-jwt' });
  assert.equal(broken.account.configured, false);
  assert.equal(await broken.account.token(), null);
  assert.match(broken.state.logs.join(), /jwt_unreadable/);
  assert.ok(!broken.state.logs.join().includes('not-a-jwt'));

  const expiredToken = jwt(start - MINUTE, 'old');
  const expired = setup({ WT_GAIJIN_JWT: expiredToken });
  assert.equal(expired.account.configured, false);
  assert.equal(await expired.account.token(), null);
  assert.match(expired.state.logs.join(), /jwt_expired/);
  assert.ok(!expired.state.logs.join().includes(expiredToken));

  const bothBroken = setup({ ...LOGIN, WT_GAIJIN_JWT: 'not-a-jwt' });
  assert.equal(bothBroken.account.configured, true);
  assert.ok(await bothBroken.account.token());
  assert.equal(bothBroken.logins(), 1);
  assert.match(bothBroken.state.logs.join(), /jwt_unreadable/);

  const valid = setup({ WT_GAIJIN_JWT: ready });
  assert.equal(valid.account.configured, true);
  valid.state.now += 2 * DAY;
  assert.equal(valid.account.configured, false, 'expires dynamically without login credentials');
});

for (const [name, answer, first] of [
  ['a banned address', () => Response.json({ status: 'ERROR', error: 'IP_ADDRESS_FORBIDDEN' }), 15 * MINUTE],
  ['HTTP 429', () => new Response('slow down', { status: 429 }), 15 * MINUTE],
  ['a wrong password', () => Response.json({ status: 'LOGINERROR' }), HOUR],
  ['two-step login', () => Response.json({ status: '2STEP', requestId: '1' }), HOUR],
  ['no answer', () => Promise.reject(new TypeError('fetch failed')), MINUTE],
  ['a page instead of JSON', () => new Response('<html>', { status: 502 }), MINUTE],
] as const)
  test(`${name}: the next login waits, and longer each time`, async () => {
    const { state, account, logins } = setup(LOGIN, answer as () => Response);
    let wait = first;
    for (let round = 1; round <= 3; round++) {
      assert.equal(await account.token(), null);
      assert.equal(logins(), round);
      state.now += wait - 1;
      assert.equal(await account.token(), null);
      assert.equal(logins(), round, 'still waiting');
      state.now += 1;
      wait *= 2;
    }
  });

test('Retry-After of the login service is kept', async () => {
  const { state, account, logins } = setup(LOGIN, () => new Response('', { status: 429, headers: { 'Retry-After': '7200' } }));
  await account.token();
  state.now += 7199_000;
  await account.token();
  assert.equal(logins(), 1);
  state.now += 1000;
  await account.token();
  assert.equal(logins(), 2);
});

test('while a renewal fails the old JWT serves until its end', async () => {
  const start = Date.parse('2026-12-28T00:00:00Z'), ready = jwt(start + HOUR / 2);
  const { state, account, logins } = setup({ ...LOGIN, WT_GAIJIN_JWT: ready }, () => new Response('', { status: 503 }));
  assert.equal(await account.token(), ready);
  assert.equal(logins(), 1);
  state.now += HOUR / 2;
  assert.equal(await account.token(), null);
});

test('a refused JWT is replaced once; a fresh one that is refused as well does not start a login loop', async () => {
  const { state, account, logins } = setup();
  const first = (await account.token())!;
  state.now += DAY;
  account.refused(first);
  account.refused(first);
  const second = (await account.token())!;
  assert.notEqual(second, first);
  account.refused(first);
  assert.equal(await account.token(), second, 'a late refusal of the old JWT does not touch the new one');
  account.refused(second);
  for (let minute = 0; minute < 9; minute++) {
    state.now += MINUTE;
    assert.equal(await account.token(), null);
  }
  assert.equal(logins(), 2);
  state.now += MINUTE;
  assert.ok(await account.token());
  assert.equal(logins(), 3);
});

test('neither account nor JWT nor the words of an answer reach the log', async () => {
  const secret = 'pass & word=1';
  const { state, account } = setup();
  const token = (await account.token())!;
  account.refused(token);
  const failing = setup(LOGIN, () => Response.json({ status: 'ERROR', error: `no user service@example.test / ${secret}` }));
  await failing.account.token();
  const lines = [...state.logs, ...failing.state.logs].join('\n');
  assert.ok(lines);
  for (const hidden of [secret, 'service@example.test', token, token.split('.')[1]]) assert.ok(!lines.includes(hidden), hidden);
});

test('only the shape of a JWT with an end counts as one', () => {
  assert.equal(readJwt(jwt(1_800_000_000_000))?.until, 1_800_000_000_000);
  for (const text of [undefined, '', 'a.b', 'a.b.c', `${Buffer.from('{}').toString('base64url')}.${Buffer.from('{}').toString('base64url')}.x`]) assert.equal(readJwt(text), null, String(text));
});
