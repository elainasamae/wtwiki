import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { githubJson, weaponTrees } from '../tools/datamine-github.mjs';

test('a short GitHub quota wait is respected exactly once', async () => {
  const waits = [];
  let count = 0;
  const result = await githubJson('/commits/master', {
    fetcher: async () => ++count === 1
      ? new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 6) } })
      : Response.json({ sha: 'resolved' }),
    wait: async ms => waits.push(ms),
  });
  assert.equal(result.sha, 'resolved');
  assert.equal(count, 2);
  assert.equal(waits.length, 1);
  assert.ok(waits[0] >= 6000 && waits[0] <= 8100);
});

test('long quota waits and permission errors do not block releases or trigger repeated requests', async () => {
  for (const [status, headers, expected] of [[403, {}, 1], [429, { 'retry-after': '3600' }, 1], [429, { 'retry-after': '3' }, 2]]) {
    let count = 0;
    await assert.rejects(githubJson('/commits/master', {
      fetcher: async () => { count++; return new Response('', { status, headers }); },
      wait: async ms => assert.equal(ms, 4000),
    }), new RegExp(`HTTP ${status}`));
    assert.equal(count, expected);
  }
});

test('the ammunition and missile imports share one parent and only use matching complete Git trees', async t => {
  const cache = await mkdtemp(join(tmpdir(), 'wt-datamine-'));
  t.after(() => rm(cache, { recursive: true, force: true }));
  const sha = 'a'.repeat(40);
  const rocket = 'b'.repeat(40);
  const bomb = 'c'.repeat(40);
  const calls = [];
  const load = async path => {
    calls.push(path);
    if (path === `/contents/weapons?ref=${sha}`) return [
      { name: 'rocketguns', type: 'dir', sha: rocket },
      { name: 'bombguns', type: 'dir', sha: bomb },
    ];
    return { sha: path.split('/').at(-1), tree: [{ type: 'blob', path: 'weapon.blkx' }], truncated: false };
  };
  const run = async () => {
    const read = weaponTrees(sha, cache, load);
    return Promise.all([read('weapons/rocketguns', 'rocket'), read('weapons/bombguns', 'bomb')]);
  };
  const trees = await run();
  assert.equal(calls.length, 3);
  calls.length = 0;
  assert.deepEqual(await run(), trees);
  assert.deepEqual(calls, []);
  await writeFile(join(cache, 'tree-rocket.json'), JSON.stringify({ sha: bomb, tree: [{}] }));
  await writeFile(join(cache, 'tree-bomb.json'), JSON.stringify({ sha: bomb, tree: [{}], truncated: true }));
  assert.deepEqual(await run(), trees);
  assert.deepEqual(calls.sort(), [`/git/trees/${rocket}`, `/git/trees/${bomb}`]);
});
