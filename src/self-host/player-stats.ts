// A player's career statistics per battle mode, from the JSON export of ThunderSkill.
// ThunderSkill only knows players somebody once looked up there, and its figures can be years old:
// every answer carries the date of the figures. "Not in its database" is an answer of its own and
// never means that the player does not exist.
// No account, cookie or token is used. A refusal or a browser check ends the request; it is not
// worked around.

export type PlayerStatsMode = {
  battles: number;
  wins: number | null;
  /** Percent, 0–100. */
  winRate: number | null;
  previousWinRate: number | null;
  deaths: number | null;
  killsPerBattle: number | null;
  previousKillsPerBattle: number | null;
  airKillsPerBattle: number | null;
  groundKillsPerBattle: number | null;
  killsPerSpawn: number | null;
  killsPerDeath: number | null;
  previousKillsPerDeath: number | null;
  /** ThunderSkill's own rating of the player in this mode ("KPD", efficiency); not kills per death. */
  efficiency: number | null;
};
export type PlayerStats = {
  nickname: string;
  /** ThunderSkill's own label, in English ("Average player"). */
  rank: string | null;
  /** When ThunderSkill last read the figures; null when it has no battle of the player. */
  updatedAt: string | null;
  /** The reading before that, which the `previous…` figures belong to. */
  previousAt: string | null;
  modes: { arcade: PlayerStatsMode | null; realistic: PlayerStatsMode | null; simulator: PlayerStatsMode | null };
  sourceUrl: string;
  /** When this site read the export. */
  fetchedAt: string;
};

const ORIGIN = 'https://thunderskill.com';
const MAX_BYTES = 100_000;
const HOUR = 3600_000;
const FOUND_FOR = 6 * HOUR;
const MISSING_FOR = HOUR;
// While ThunderSkill does not answer, figures read before are shown for this long, marked as stale.
const KEEP_FOR = 7 * 24 * HOUR;
const MAX_SAVED = 2000;
const MAX_CLIENTS = 2000;

// Slashes and names of dots only would leave the path of the export.
const validNick = (nick: string) => !!nick && nick.length <= 64 && !/[\u0000-\u001f\u007f/\\]|^\.+$/.test(nick);
export const playerStatsPage = (nickname: string) => `${ORIGIN}/en/stat/${encodeURIComponent(nickname)}`;

/** "2018-10-12 23:57:31", Moscow time (compared with the clock on a record made during a request, 2026-12-27). */
function instant(value: unknown) {
  const parts = typeof value === 'string' ? /^(20\d\d-\d\d-\d\d) (\d\d:\d\d:\d\d)$/.exec(value) : null;
  const time = parts ? Date.parse(`${parts[1]}T${parts[2]}+03:00`) : NaN;
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

const MODES = [
  ['arcade', 'a'],
  ['realistic', 'r'],
  ['simulator', 's'],
] as const;

function readMode(raw: Record<string, unknown>, letter: string): PlayerStatsMode | null {
  // The export drops the mode's own prefix wherever it first stands in a name: "kps_applicable" is
  // "kpapplicable" in simulator battles ("s_").
  const field = (name: string) => raw[name] ?? raw[name.replace(`${letter}_`, '')];
  const number = (name: string, max = 1e9) => {
    const value = field(name);
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
  };
  const battles = number('mission');
  if (!battles) return null;
  // Unknown deaths are -1, and the kills per death are then empty or a meaningless 0.
  const deaths = number('death');
  const perDeath = (name: string) => (deaths === null ? null : number(name));
  return {
    battles,
    wins: number('win', battles),
    winRate: number('winrate', 100),
    previousWinRate: number('prev_winrate', 100),
    deaths,
    killsPerBattle: number('kb'),
    previousKillsPerBattle: number('prev_kb'),
    airKillsPerBattle: number('kb_air'),
    groundKillsPerBattle: number('kb_ground'),
    killsPerSpawn: field('kps_applicable') === false ? null : number('kps'),
    killsPerDeath: perDeath('kd'),
    previousKillsPerDeath: perDeath('prev_kd'),
    efficiency: number('kpd'),
  };
}

/** Null for anything but the export of exactly this nickname: "Defyn" and "defyn" are two players. */
export function parsePlayerStats(value: unknown, nickname: string, fetchedAt = new Date().toISOString()): PlayerStats | null {
  const stats = (value as { stats?: Record<string, unknown> } | null)?.stats;
  if (!stats || typeof stats !== 'object' || stats.nick !== nickname) return null;
  const raw = MODES.map(([, letter]) => stats[letter]);
  if (raw.some((mode) => !mode || typeof mode !== 'object' || Array.isArray(mode))) return null;
  const [arcade, realistic, simulator] = MODES.map(([, letter], index) => readMode(raw[index] as Record<string, unknown>, letter));
  // A record without battles has the time somebody first asked for the name, not that of any figures.
  const played = !!(arcade || realistic || simulator);
  const rank = typeof stats.rank === 'string' ? stats.rank.trim() : '';
  return {
    nickname,
    rank: played && /^[\p{L} -]{1,40}$/u.test(rank) ? rank : null,
    updatedAt: played ? instant(stats.last_stat) : null,
    previousAt: played ? instant(stats.pre_last_stat) : null,
    modes: { arcade, realistic, simulator },
    sourceUrl: playerStatsPage(nickname),
    fetchedAt,
  };
}

async function readText(response: Response) {
  if (Number(response.headers.get('Content-Length')) > MAX_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_BYTES) return null;
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks).toString('utf8');
}

type Found = { stats: PlayerStats | null };
type Answer = Found | { failed: true } | { busy: number };

export function createPlayerStats(
  options: {
    fetcher?: typeof fetch;
    now?: () => number;
    timeoutMs?: number;
    /** New names one visitor may ask ThunderSkill for per minute; answers kept here cost nothing. */
    perClient?: number;
    /** Requests to ThunderSkill per minute, for all visitors together. */
    perMinute?: number;
    concurrent?: number;
  } = {},
) {
  const { fetcher = fetch, now = Date.now, timeoutMs = 8000, perClient = 10, perMinute = 30, concurrent = 4 } = options;
  const saved = new Map<string, Found & { at: number }>();
  const pending = new Map<string, Promise<Answer>>();
  const clients = new Map<string, number[]>();
  let sent: number[] = [];
  // During an outage or a refusal nobody asks again for a while: no visitor waits for the timeout in vain.
  let pausedUntil = 0;

  const secondsUntilFree = (times: number[]) => Math.max(1, Math.ceil((times[0] + 60_000 - now()) / 1000));
  const withinMinute = (times: number[]) => times.filter((at) => now() - at < 60_000);
  const pause = (ms: number) => {
    pausedUntil = Math.max(pausedUntil, now() + ms);
  };

  async function retrieve(nickname: string): Promise<Answer> {
    try {
      const response = await fetcher(`${playerStatsPage(nickname)}/export/json`, {
        headers: { Accept: 'application/json', 'User-Agent': 'player-stats-reader/1.0' },
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await readText(response);
      // A name it does not have is answered with these two words; any other 404 is a page, so the export has moved.
      if (response.status === 404 && text?.trim().toLowerCase() === 'not found') return { stats: null };
      if (response.ok) {
        const stats = text ? parsePlayerStats(JSON.parse(text), nickname, new Date(now()).toISOString()) : null;
        return stats ? { stats } : { failed: true };
      }
      // Only what concerns every name pauses the others; one odd name must not.
      const wait = Number(response.headers.get('Retry-After')) * 1000 || 0;
      if (response.status === 429 || response.status === 403) pause(Math.min(Math.max(wait, 10 * 60_000), HOUR));
      else if (response.status >= 500) pause(60_000);
    } catch (error) {
      if (!(error instanceof SyntaxError)) pause(60_000);
    }
    return { failed: true };
  }

  async function lookup(nickname: string, client = 'unknown'): Promise<(Found & { stale: boolean }) | Exclude<Answer, Found>> {
    const kept = saved.get(nickname);
    const age = kept ? now() - kept.at : Infinity;
    if (kept && age < (kept.stats ? FOUND_FOR : MISSING_FOR)) return { stats: kept.stats, stale: false };
    const fallback = <T extends Exclude<Answer, Found>>(answer: T) =>
      kept?.stats && age < KEEP_FOR ? { stats: kept.stats, stale: true } : answer;

    let work = pending.get(nickname);
    if (!work) {
      if (pausedUntil > now()) return fallback({ failed: true });
      const own = withinMinute(clients.get(client) ?? []);
      if (own.length >= perClient) return fallback({ busy: secondsUntilFree(own) });
      sent = withinMinute(sent);
      if (sent.length >= perMinute) return fallback({ busy: secondsUntilFree(sent) });
      if (pending.size >= concurrent) return fallback({ busy: 2 });
      sent.push(now());
      clients.delete(client);
      if (clients.size >= MAX_CLIENTS) clients.delete(clients.keys().next().value!);
      clients.set(client, [...own, now()]);
      work = retrieve(nickname)
        .then((answer) => {
          if ('stats' in answer) {
            saved.delete(nickname);
            if (saved.size >= MAX_SAVED) saved.delete(saved.keys().next().value!);
            saved.set(nickname, { ...answer, at: now() });
          }
          return answer;
        })
        .finally(() => pending.delete(nickname));
      pending.set(nickname, work);
    }
    const answer = await work;
    return 'stats' in answer ? { stats: answer.stats, stale: false } : fallback(answer);
  }

  const reply = (body: unknown, status: number, headers: Record<string, string> = {}) =>
    Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });

  return {
    lookup,
    /** GET /api/player-stats?nickname= */
    async handler(request: Request) {
      if (request.method !== 'GET') return reply({ status: 'invalid', error: '仅支持 GET 请求。' }, 405, { Allow: 'GET' });
      const nickname = new URL(request.url).searchParams.get('nickname')?.trim() ?? '';
      if (!validNick(nickname)) return reply({ status: 'invalid', error: '请输入完整玩家昵称，最多 64 个字符。' }, 400);
      const answer = await lookup(nickname, request.headers.get('CF-Connecting-IP') || 'unknown');
      if ('busy' in answer)
        return reply({ status: 'busy', stats: null, error: '生涯统计查询过于频繁，请稍后再试。' }, 429, { 'Retry-After': String(answer.busy) });
      if ('failed' in answer)
        return reply({ status: 'unavailable', stats: null, error: 'ThunderSkill 暂时无法访问，请稍后再试。' }, 503);
      return answer.stats
        ? reply({ status: 'available', stale: answer.stale, stats: answer.stats }, 200)
        : reply({ status: 'not_found', stats: null, error: 'ThunderSkill 还没有收录这名玩家。' }, 404);
    },
  };
}
