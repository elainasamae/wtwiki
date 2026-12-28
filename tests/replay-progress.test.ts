import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamReplayResults } from '../src/replays/progress';
import { readReplayStream } from '../src/replays/client-response';
import { withCardFields } from '../src/replays/card';
import { replayTimeoutMs, type BattlePerformance, type Replay, type ReplayUpdate } from '../src/replays/core';

const items: Replay[] = Array.from({ length: 20 }, (_, i) => ({
  id: String(20 - i),
  mission: 'Map',
  startTime: 100 - i,
  duration: 60,
  mode: 'realistic',
  vehicleType: 'tank',
  url: `https://warthunder.com/en/tournament/replay/${20 - i}`,
}));
const stats = (item: Replay, pending = false): BattlePerformance => ({
  status: 'available',
  replayId: item.id,
  userId: '1',
  gameVersion: 'test',
  kills: 1,
  airKills: 0,
  groundKills: 1,
  navalKills: 0,
  aiKills: 0,
  assists: 2,
  deaths: 1,
  score: 100,
  captures: 0,
  team: 1,
  teamRank: 2,
  teamPlayers: 16,
  outcome: pending ? 'unknown' : 'victory',
  detailsPending: pending,
  roomBattleRating: 10,
  playerCountries: ['usa'],
});

test('scores outside the returned battles cannot reach cards or totals, even in progress', async () => {
  const result = { nickname: 'Driver', fetchedAt: 'now', items: [items[0]] };
  for (const invalid of [
    { latestBattle: stats(items[1]) },
    { battlePerformances: [stats(items[0]), stats(items[1])] },
  ]) {
    const value = { ...result, ...invalid };
    let shown = 0;
    const body = [{ type: 'result', value }, { type: 'done', value }]
      .map(update => JSON.stringify(update) + '\n').join('');
    await assert.rejects(readReplayStream(new Response(body, {
      headers: { 'Content-Type': 'application/x-ndjson' },
    }), () => shown++), /有效回放数据/);
    assert.equal(shown, 0);
  }
});

test('all available battles fit in the final record regardless of network chunk boundaries', async () => {
  const battles = Array.from({ length: 1000 }, (_, i) => ({
    ...items[0], id: String(i + 1), startTime: 1700000000 - i,
  }));
  const value = withCardFields({
    nickname: 'Driver', fetchedAt: '2026-10-05T00:00:00Z', items: battles,
    battlePerformances: battles.map(item => ({
      ...stats(item), sortieVehicles: [
        { id: 'ussr_t_34_85_zis_53', name: 'T-34-85' },
        { id: 'ussr_t_35', name: 'T-35' },
        { id: 'ussr_is_2', name: 'IS-2' },
      ],
    })),
  }, battles.length);
  const line = JSON.stringify({ type: 'done', value }) + '\n';
  assert(line.length > 1024 * 1024);
  const headers = { 'Content-Type': 'application/x-ndjson' };
  for (const chunk of [line.length, 65536]) {
    const body = new ReadableStream({
      start(controller) {
        const bytes = new TextEncoder().encode(line);
        for (let i = 0; i < bytes.length; i += chunk) controller.enqueue(bytes.subarray(i, i + chunk));
        controller.close();
      },
    });
    const result = await readReplayStream(new Response(body, { headers }), () => {});
    assert.equal(result.items.length, 1000);
    assert.equal(result.battlePerformances?.at(-1)?.usedVehicles?.length, 3);
  }
});

test('all 1000 battles fit the stream budget with and without a scoreboard filter', async () => {
  const battles = Array.from({ length: 1000 }, (_, i) => ({
    ...items[0], id: String(1000 - i), startTime: 1700000000 - i,
  }));
  for (const filtered of [true, false]) {
    const response = streamReplayResults(
      { nickname: 'Driver', limit: 1000, mode: 'all' },
      async (page, size) => battles.slice((page - 1) * size, page * size),
      async (item, summary) => stats(item, summary),
      filtered, true, new AbortController().signal, Date.now, undefined, undefined, true,
    );
    const wire = await response.arrayBuffer();
    assert.ok(wire.byteLength < 8 * 1024 * 1024, 'leave room for scores with vehicle details');
    let seen = 0;
    const result = await readReplayStream(new Response(wire, { headers: response.headers }), update => {
      if (update.phase !== 'stats') return;
      const { items, battlePerformances } = update.value;
      assert.ok(items.length >= seen);
      seen = items.length;
      assert.equal(battlePerformances?.length, update.loaded);
      assert.equal(battlePerformances?.at(-1)?.replayId, items[update.loaded - 1]?.id);
    }, 'Driver');
    assert.equal(seen, 1000);
    assert.equal(result.battlePerformances?.length, 1000);
    assert.equal(result.items.at(-1)?.id, '1');
  }
});

test('late scores follow card order across batches without changing earlier snapshots', async () => {
  const base = { nickname: 'Driver', fetchedAt: 'now' };
  const patch = (item: Replay) => ({ type: 'patch', item, performance: stats(item) });
  const records = [
    { type: 'result', value: { ...base, items: [items[0], items[2]] } },
    patch(items[2]),
    { type: 'batch', value: { ...base, items: [items[1]] } },
    patch(items[1]),
    patch(items[0]),
    patch(items[2]),
    { type: 'done', value: { ...base, items: items.slice(0, 3) } },
  ];
  const snapshots: { replayId: string }[][] = [];
  const body = records.map(record => JSON.stringify(record) + '\n').join('');
  await readReplayStream(new Response(body, {
    headers: { 'Content-Type': 'application/x-ndjson' },
  }), update => snapshots.push(update.value.battlePerformances ?? []));
  assert.deepEqual(snapshots.map(scores => scores.map(score => score.replayId)), [
    [], ['18'], ['18'], ['19', '18'], ['20', '19', '18'], ['20', '19', '18'],
  ]);
});

test('an appended replay batch cannot replace cards or mix queries', async () => {
  const value = { nickname: 'Driver', fetchedAt: 'now', items: [items[0]] };
  const page = { ...value, items: [items[1]] };
  for (const invalid of [value, { ...page, nickname: 'Other' }, { ...page, fetchedAt: 'later' },
    { ...page, battlePerformances: [stats(items[0])] }]) {
    const body = [{ type: 'result', value }, { type: 'batch', value: invalid }]
      .map(update => JSON.stringify(update) + '\n').join('');
    let shown = 0;
    await assert.rejects(readReplayStream(new Response(body, {
      headers: { 'Content-Type': 'application/x-ndjson' },
    }), () => shown++), /有效回放数据/);
    assert.equal(shown, 1);
  }
});

test('100 streams page-one scores before older pages and transfers per-card patches', async () => {
  const all = Array.from({ length: 100 }, (_, i) => ({
    ...items[0],
    id: String(100 - i),
    startTime: 1000 - i,
  }));
  let firstPageShown = false;
  let release!: () => void;
  const olderPage = new Promise<void>((resolve) => {
    release = resolve;
  });
  const response = streamReplayResults(
    { nickname: 'popPower', limit: 100, mode: 'all' },
    async (page, size) => {
      assert.equal(size, 20);
      if (page === 2) {
        await olderPage;
        assert.equal(firstPageShown, true);
      }
      return all.slice((page - 1) * size, page * size);
    },
    async (item, summary) => stats(item, summary),
    false,
    true,
    new AbortController().signal,
  );
  const measuring = response.clone().text();
  const result = await readReplayStream(response, (update) => {
    if (update.phase === 'stats' && update.loaded === 20) {
      firstPageShown = true;
      release();
    }
  });
  assert.equal(result.items.length, 100);
  assert.equal(result.battlePerformances?.length, 100);
  assert.deepEqual(
    result.items.map((i) => i.id),
    all.map((i) => i.id),
  );
  const wire = await measuring;
  assert.ok(wire.includes('"type":"patch"'));
  assert.ok(
    new TextEncoder().encode(wire).length < 500000,
    '100-card updates do not resend every scoreboard',
  );
});

test('all 20 scoreboards arrive before blocked details, concurrency/order remain bounded', async () => {
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  let active = 0,
    max = 0,
    basicsReady!: () => void;
  const ready = new Promise<void>((resolve) => {
    basicsReady = resolve;
  });
  const updates: Extract<ReplayUpdate, { type: 'result' }>[] = [];
  const response = streamReplayResults(
    { nickname: 'popPower', limit: 20, mode: 'all' },
    async () => items,
    async (item, summary) => {
      active++;
      max = Math.max(max, active);
      if (!summary) await blocked;
      active--;
      return stats(item, summary);
    },
    false,
    true,
    new AbortController().signal,
  );
  const reading = readReplayStream(response, (update) => {
    updates.push(update);
    if (update.phase === 'stats' && update.loaded === 20) basicsReady();
  });
  await ready;
  const initial = updates.at(-1)!.value;
  assert.equal(initial.battlePerformances?.length, 20);
  assert.equal(initial.battlePerformances![0].status, 'available');
  assert.deepEqual(
    initial.items.map((i) => i.id),
    items.map((i) => i.id),
  );
  assert.ok(initial.battlePerformances!.every((s) => s.status === 'available' && s.detailsPending));
  release();
  const result = await reading;
  assert.equal(max, 3);
  assert.ok(
    result.battlePerformances!.every(
      (s) => s.status === 'available' && s.outcome === 'victory' && !s.detailsPending,
    ),
  );
});

test('filtered streaming counts only available scores, including zero; detail failure retains them', async () => {
  const response = streamReplayResults(
    { nickname: 'popPower', limit: 5, mode: 'all' },
    async (page) => (page === 1 ? items : []),
    async (item, summary) =>
      summary && Number(item.id) % 2 === 0
        ? { ...stats(item, true), score: 0 }
        : { status: 'unavailable', replayId: item.id, reason: 'download failed' },
    true,
    true,
    new AbortController().signal,
  );
  const result = await readReplayStream(response, () => {});
  assert.deepEqual(
    result.items.map((i) => i.id),
    ['20', '18', '16', '14', '12'],
  );
  assert.equal(result.performanceFilter?.stopped, 'enough');
  assert.ok(
    result.battlePerformances!.every(
      (s) => s.status === 'available' && s.score === 0 && !s.detailsPending,
    ),
  );
});

test('an empty country filter preserves the scan count without announcing nonexistent details', async () => {
  const response = streamReplayResults(
    { nickname: 'Driver', limit: 5, mode: 'all', country: 'china' },
    async () => items.slice(0, 3),
    async item => stats(item),
    true, true, new AbortController().signal, Date.now, () => false,
  );
  const result = await readReplayStream(response, update => assert.notEqual(update.phase, 'details'));
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.performanceFilter, { requested: 5, scanned: 3, stopped: 'end' });
});

test('a detail timeout keeps the scoreboard without reporting a completed lookup', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const response = streamReplayResults(
    { nickname: 'Driver', limit: 1, mode: 'all' },
    async () => items.slice(0, 1),
    async (item, summary, signal) => {
      if (summary) return stats(item, true);
      // A stopped download may resolve to an unavailable score rather than reject.
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
      return { status: 'unavailable', replayId: item.id, reason: 'timeout' };
    },
    false,
    true,
    new AbortController().signal,
  );
  const updates: Extract<ReplayUpdate, { type: 'result' }>[] = [];
  await assert.rejects(readReplayStream(response, (update) => {
    updates.push(update);
    if (update.phase === 'details' && !update.loaded) t.mock.timers.tick(replayTimeoutMs(1));
  }), /读取超时/);
  assert.equal(updates.at(-1)?.value.battlePerformances?.[0].status, 'available');
  assert.equal(updates.at(-1)?.loaded, 0);
});

test('a failed stream stops sibling downloads before they can fetch more battles', async () => {
  const signals: AbortSignal[] = [];
  const response = streamReplayResults(
    { nickname: 'Driver', limit: 20, mode: 'all' },
    async () => items,
    async (item, _summary, signal) => {
      signals.push(signal);
      if (item.id === items[0].id) throw Error('failed');
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
      return stats(item);
    },
    false,
    true,
    new AbortController().signal,
  );
  // The HTTP server drains the stream, independently of the browser's reader.
  assert.match(await response.text(), /暂时无法读取/);
  assert.equal(signals.length, 3);
  assert.ok(signals.every(signal => signal.aborted));
});

test('stream cancellation aborts pending downloads and stops launching later work', async () => {
  let started = 0,
    stopped!: () => void;
  const ended = new Promise<void>((resolve) => {
    stopped = resolve;
  });
  const response = streamReplayResults(
    { nickname: 'popPower', limit: 20, mode: 'all' },
    async () => items,
    async (item, _summary, signal) => {
      started++;
      await new Promise<void>((resolve) =>
        signal.addEventListener(
          'abort',
          () => {
            stopped();
            resolve();
          },
          { once: true },
        ),
      );
      return stats(item);
    },
    false,
    true,
    new AbortController().signal,
  );
  const reader = response.body!.getReader();
  await reader.read();
  await reader.cancel();
  await ended;
  assert.ok(started <= 3);
});

test('stream reader handles split Chinese/JSON chunks and refuses truncated/error streams', async () => {
  const value = { nickname: '玩家', fetchedAt: 'now', items: [] };
  const bytes = new TextEncoder().encode(
    JSON.stringify({ type: 'result', value, phase: 'stats', loaded: 0, total: 0 }) +
      '\n' +
      JSON.stringify({ type: 'done', value }) +
      '\n',
  );
  const body = new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i++) c.enqueue(bytes.slice(i, i + 1));
      c.close();
    },
  });
  const headers = { 'Content-Type': 'application/x-ndjson' };
  assert.deepEqual(await readReplayStream(new Response(body, { headers }), () => {}), value);
  await assert.rejects(
    readReplayStream(
      new Response(
        JSON.stringify({ type: 'result', value, phase: 'stats', loaded: 0, total: 0 }) + '\n',
        { headers },
      ),
      () => {},
    ),
    /连接中断/,
  );
  await assert.rejects(
    readReplayStream(new Response('{"type":"error","error":"稍后重试"}\n', { headers }), () => {}),
    /稍后重试/,
  );
});
