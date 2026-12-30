import fs from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const api = 'https://api.github.com/repos/gszabi99/War-Thunder-Datamine';

// A rebuild holds the release lock. Wait only for an imminent reset, otherwise
// leave the cached work for the next timer instead of hammering an exhausted quota.
export async function githubJson(path, { fetcher = fetch, wait = sleep } = {}) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetcher(api + path, {
        headers: { 'User-Agent': 'WTWIKI-datamine-update', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(30000),
      });
    } catch (error) {
      if (attempt >= 2) throw error;
      await wait(1000 * (attempt + 1));
      continue;
    }
    if (response.ok) return response.json();
    const { status, headers } = response;
    await response.body?.cancel();
    if (status === 403 || status === 429) {
      const reset = headers.get('x-ratelimit-remaining') === '0' ? Number(headers.get('x-ratelimit-reset')) * 1000 : 0;
      const retry = Number(headers.get('retry-after')) * 1000;
      const delay = Math.max(retry, reset - Date.now());
      if (delay > 0 && delay <= 90000 && !attempt) {
        console.warn(`GitHub HTTP ${status}: waiting ${Math.ceil(delay / 1000) + 1}s for quota reset`);
        await wait(delay + 1000);
        continue;
      }
      const hint = delay > 0 ? `; retry after ${Math.ceil(delay / 1000)}s` : '';
      throw Error(`GitHub HTTP ${status} ${path}${hint}`);
    }
    if (status < 500 || attempt >= 2) throw Error(`GitHub HTTP ${status} ${path}`);
    await wait(1000 * (attempt + 1));
  }
}

export async function cachedJson(file, valid, load) {
  try {
    const value = JSON.parse(await fs.readFile(file, 'utf8'));
    if (valid(value)) return value;
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  const value = await load();
  if (!valid(value)) throw Error(`Invalid or truncated datamine metadata: ${file}`);
  await fs.writeFile(file, JSON.stringify(value));
  return value;
}

// The contents endpoint is capped at 1000 items. Share the parent listing,
// then read the complete tree identified by each directory's Git object ID.
export function weaponTrees(sha, cache, request = githubJson) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid datamine commit');
  const parents = new Map();
  return async (dir, key) => {
    const parent = dir.slice(0, dir.lastIndexOf('/'));
    const name = dir.split('/').at(-1);
    if (!parents.has(parent)) {
      // Keep the old rocket cache name so an interrupted run also works offline.
      const file = key === 'aircraft' ? 'parent-aircraft.json' : 'parent-rocket.json';
      parents.set(parent, cachedJson(`${cache}/${file}`,
        rows => Array.isArray(rows) && rows.some(row => row?.type === 'dir' && row.name === name),
        () => request(`/contents/${parent}?ref=${sha}`)));
    }
    const entry = (await parents.get(parent)).find(row => row.type === 'dir' && row.name === name);
    if (!/^[a-f0-9]{40}$/.test(entry?.sha)) throw Error(`Missing directory: ${dir}`);
    const data = await cachedJson(`${cache}/tree-${key}.json`,
      tree => tree?.sha === entry.sha && !tree.truncated && Array.isArray(tree.tree) && tree.tree.length > 0,
      () => request(`/git/trees/${entry.sha}`));
    return data.tree;
  };
}
