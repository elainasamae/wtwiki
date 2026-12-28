// Any player's public War Thunder profile, read from the game's own servers at the moment of the question:
// nickname → uid (nick server), then the public statistics of the profile (char server). The site keeps no list of
// players: a name nobody has asked for before is found the same way as a known one.
// Hosts: "production" of config/network.blk in the game's char.vromfs; actions and fields:
// https://furro404.github.io/WT_KNOWLEDGE_DOCS/05-char-server-api/ and the client's scripts/user/userInfoStats.nut.
// The requests need the site's own account (gaijin-account.ts). Without one every question is answered
// "not_configured"; there is no other source. Penalties and the last login, which the answer also holds, are not read.
import { requireFixedAdmin, type AccountEnv } from '../accounts/server';
import { decodeDataBlock, isDataBlock, type DataBlock } from './data-block';
import { createGaijinAccount, type GaijinAccount } from './gaijin-account';

export const BRANCHES = ['air', 'helicopter', 'ground', 'naval'] as const;
export type Branch = (typeof BRANCHES)[number];
/** What the game counts per vehicle class; the kills are the game's own "targets destroyed". */
export type PlayerCounters = { respawns: number; playSeconds: number; airKills: number; groundKills: number; navalKills: number };
export type PlayerStatsMode = PlayerCounters & {
  battles: number;
  wins: number;
  /** Percent, 0–100. */
  winRate: number;
  /** Null where the game gives none for the mode. */
  deaths: number | null;
  branches: Partial<Record<Branch, PlayerCounters>>;
};
export type PlayerStats = {
  uid: string;
  nickname: string;
  /** 1–100, from the account's experience and the game's own table. */
  level: number | null;
  /** Id of the title in use; its text is in src/player/titles. */
  title: string | null;
  avatarUrl: string | null;
  squadron: { tag: string; name: string | null } | null;
  registeredAt: string | null;
  modes: Record<'arcade' | 'realistic' | 'simulator', PlayerStatsMode | null>;
  /** Vehicles owned per nation, by the nation names of the site's replay tables. */
  nations: { country: string; vehicles: number; elite: number }[];
  /** When this site read the profile. */
  fetchedAt: string;
};

const CHAR_HOSTS = [2, 3, 4, 5].map((number) => `https://char-lw-nl-005-${number}.warthunder.com`);
const CONTACT_HOSTS = ['https://contact-proxy-01.gaijin.net', 'https://contact-proxy-02.gaijin.net'];
const NICK_SERVER = 'https://nick-server.gaijin.net/public/resolve/nicks';
const AGENT = 'player-stats-reader/1.0';
const MAX_BYTES = 4_000_000;
const MINUTE = 60_000, HOUR = 60 * MINUTE;
const FOUND_FOR = 30 * MINUTE;
const MISSING_FOR = 5 * MINUTE;
const NAMES_FOR = 10 * MINUTE;
// While Gaijin does not answer, figures read before are shown for this long, marked as stale.
const KEEP_FOR = 24 * HOUR;
const MAX_SAVED = 1000;
const MAX_CLIENTS = 2000;
export const MIN_PREFIX = 2;
const MAX_SUGGESTIONS = 10;
// The search returns this many names at most, the oldest accounts first: a full list may lack the one looked for.
const MAX_FOUND = 500;

/** exp_for_playerRank of config/rank.blk (2026-12-28): the experience each account level starts at. */
const LEVELS = [
  500, 1800, 5000, 11600, 23500, 42700, 71700, 113200, 170100, 245600,
  322600, 401400, 482100, 564600, 648900, 735000, 822900, 912700, 1004300, 1097700,
  1192900, 1290000, 1388900, 1489600, 1592100, 1696500, 1802700, 1910700, 2020500, 2132200,
  2245700, 2361000, 2478100, 2597100, 2717900, 2840500, 2964900, 3091200, 3219300, 3349200,
  3480900, 3614500, 3749900, 3887100, 4026100, 4167000, 4309700, 4454200, 4600500, 4748700,
  4898700, 5050500, 5204100, 5359600, 5516900, 5676000, 5836900, 5999600, 6164200, 6330600,
  6498800, 6668800, 6840700, 7014400, 7189900, 7367200, 7546400, 7727400, 7910200, 8094800,
  8281300, 8469600, 8659700, 8851600, 9045400, 9241000, 9438400, 9637600, 9838700, 10041600,
  10246300, 10452800, 10661200, 10871400, 11083400, 11297200, 11512900, 11730400, 11949700, 12170800,
  12393800, 12618600, 12845200, 13073600, 13303900, 13536000, 13769900, 14005600, 14243100, 14482500,
];
// Vehicle classes of summary.<bucket>.<difficulty> (statsFm of userInfoStats.nut).
const CLASSES: Record<Branch, string[]> = {
  air: ['fighter', 'bomber', 'assault'],
  helicopter: ['helicopter'],
  ground: ['tank', 'tank_destroyer', 'heavy_tank', 'SPAA'],
  naval: ['torpedo_boat', 'gun_boat', 'torpedo_gun_boat', 'submarine_chaser', 'destroyer', 'naval_ferry_barge', 'cruiser'],
};
// The mode's names in the battle totals, and in the leaderboard and the vehicle statistics.
const MODES = [['arcade', 'arcade', 'arcade'], ['realistic', 'realistic', 'historical'], ['simulator', 'hardcore', 'simulation']] as const;

const validNick = (nick: string) => !!nick && nick.length <= 64 && !/[\u0000-\u001f\u007f]/.test(nick);
const isPlainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const parseUid = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value)
    : typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value) ? value
    : null;
const child = (block: DataBlock | undefined, name: string) => block?.children.find((one) => one.name === name);
const text = (block: DataBlock | undefined, name: string, longest = 200) => {
  const value = block?.fields.get(name);
  return typeof value === 'string' && value.trim() && value.length <= longest && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : null;
};
/** A counter: whole numbers above 2³¹ come as text. */
const number = (block: DataBlock | undefined, name: string) => {
  const value = Number(block?.fields.get(name));
  return Number.isFinite(value) && value >= 0 ? value : null;
};

function counters(blocks: (DataBlock | undefined)[]): PlayerCounters {
  const sum = (name: string) => blocks.reduce((total, block) => total + (number(block, name) ?? 0), 0);
  return { respawns: sum('respawns'), playSeconds: sum('timePlayed'), airKills: sum('air_kills'), groundKills: sum('ground_kills'), navalKills: sum('naval_kills') };
}
function readMode(profile: DataBlock, difficulty: string, record: string): PlayerStatsMode | null {
  const totals = child(child(child(profile, 'summary'), 'pvp_played'), difficulty);
  const battles = number(totals, 'missionsComplete') ?? 0;
  const wins = Math.min(number(totals, 'victories') ?? 0, battles);
  if (!battles) return null;
  const branches: PlayerStatsMode['branches'] = {};
  for (const branch of BRANCHES) {
    const own = counters(CLASSES[branch].map((name) => child(totals, name)));
    if (own.respawns || own.playSeconds) branches[branch] = own;
  }
  // As the client counts: a total of the mode itself, where there is one, before the sum of its classes.
  const sums = counters(Object.values(CLASSES).flat().map((name) => child(totals, name)));
  const all: PlayerCounters = {
    respawns: number(totals, 'respawns') ?? sums.respawns,
    playSeconds: number(totals, 'timePlayed') ?? sums.playSeconds,
    airKills: number(totals, 'air_kills') ?? sums.airKills,
    groundKills: number(totals, 'ground_kills') ?? sums.groundKills,
    navalKills: number(totals, 'naval_kills') ?? sums.navalKills,
  };
  // The totals per class know no deaths: they come from the all-time leaderboard record of the mode, whose values
  // stand under the name of the period once more, or else from the statistics per vehicle.
  const place = child(child(child(child(profile, 'leaderboard'), record), 'value_total'), 'deaths');
  const vehicles = child(child(child(profile, 'userstat'), record), 'total')?.children;
  const deaths = number(place, 'value_total') ??
    (vehicles?.length ? vehicles.reduce((total, vehicle) => total + (number(vehicle, 'deaths') ?? 0), 0) : null);
  return { battles, wins, winRate: (wins / battles) * 100, ...all, deaths, branches };
}

/** The public profile, or null for a block that is none. `card` is the player's entry of cln_get_users_terse_info. */
export function parsePlayerStats(answer: DataBlock, player: { uid: string; nickname: string }, card?: DataBlock, fetchedAt = new Date().toISOString()): PlayerStats | null {
  // Some answers are wrapped in one block of their own.
  const profile = answer.fields.size || answer.children.length !== 1 ? answer : answer.children[0];
  const uid = profile.fields.get('userid');
  if (!text(profile, 'nick') || (uid !== undefined && String(uid) !== player.uid)) return null;
  const experience = number(profile, 'exp');
  const icon = text(card, 'pilotIcon', 80) ?? text(profile, 'icon', 80) ?? text(profile, 'iconName', 80);
  const tag = text(profile, 'clanTag', 64) ?? text(card, 'clanTag', 64);
  const registered = number(profile, 'registerDay');
  // Seconds since 1970, or days.
  const registeredAt = registered ? registered * (registered < 100_000 ? 86400_000 : 1000) : 0;
  const [arcade, realistic, simulator] = MODES.map(([, difficulty, record]) => readMode(profile, difficulty, record));
  const title = text(profile, 'title', 80) ?? text(card, 'title', 80);
  return {
    uid: player.uid,
    nickname: player.nickname,
    level: experience === null ? null : LEVELS.filter((from) => experience >= from).length || null,
    title: title && /^[\w-]+$/.test(title) ? title : null,
    avatarUrl: icon && /^[a-z0-9_-]+$/i.test(icon) ? `https://avatars.warthunder.com/img/${icon}.png` : null,
    squadron: tag ? { tag, name: text(profile, 'clanName') ?? text(card, 'clanName') } : null,
    registeredAt: registeredAt > Date.UTC(2009, 0) && registeredAt < Date.parse(fetchedAt) + 48 * HOUR ? new Date(registeredAt).toISOString() : null,
    modes: { arcade, realistic, simulator },
    nations: (child(profile, 'unitsPerCountry')?.children ?? [])
      .filter((nation) => /^country_[a-z_]+$/.test(nation.name) && number(nation, 'numUnits'))
      .map((nation) => ({ country: nation.name.replace('country_', ''), vehicles: number(nation, 'numUnits')!, elite: number(nation, 'numEliteUnits') ?? 0 }))
      .sort((a, b) => b.vehicles - a.vehicles),
    fetchedAt,
  };
}

async function readBytes(response: Response) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) return new Uint8Array(Buffer.concat(chunks));
      size += part.value.byteLength;
      if (size > MAX_BYTES) throw new Error('TOO_LARGE');
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

type Found = { stats: PlayerStats } | { missing: 'player' | 'profile'; similar: string[] };
type Failure = { failed: true } | { busy: number };
type Player = { uid: string; nick: string };
/** Names with the same beginning, shortest first; `complete`: list was not capped by MAX_FOUND; `allStored`: every match is kept in `players`. */
type Names = { players: Player[]; complete: boolean; allStored: boolean; at: number };
/** The code of an answer that refuses the question (TOKEN_EXPIRED, OBSOLETE_USER_PROFILE …). */
class Refusal extends Error {}

/** Questions per minute: of one visitor, and of all of them together, since the account is one. */
function createLimit(perClient: number, perMinute: number, now: () => number) {
  const clients = new Map<string, number[]>();
  let all: number[] = [];
  const recent = (times: number[]) => times.filter((at) => now() - at < MINUTE);
  const seconds = (times: number[]) => Math.max(1, Math.ceil((times[0] + MINUTE - now()) / 1000));
  /** 0, or the seconds to wait. */
  return (client: string) => {
    const own = recent(clients.get(client) ?? []);
    all = recent(all);
    if (own.length >= perClient) return seconds(own);
    if (all.length >= perMinute) return seconds(all);
    all.push(now());
    clients.delete(client);
    if (clients.size >= MAX_CLIENTS) clients.delete(clients.keys().next().value!);
    clients.set(client, [...own, now()]);
    return 0;
  };
}
function keep<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  if (map.size >= MAX_SAVED) map.delete(map.keys().next().value!);
  map.set(key, value);
}

export function createPlayerStats(
  options: {
    account?: GaijinAccount;
    fetcher?: typeof fetch;
    now?: () => number;
    timeoutMs?: number;
    log?: (line: string) => void;
    /** New names one visitor may look up per minute; answers kept here cost nothing. */
    perClient?: number;
    perMinute?: number;
    /** The same for the names suggested while typing. */
    searchesPerClient?: number;
    searchesPerMinute?: number;
    concurrent?: number;
  } = {},
) {
  const { fetcher = fetch, now = Date.now, timeoutMs = 8000, log = console.warn, perClient = 10, perMinute = 20, searchesPerClient = 30, searchesPerMinute = 40, concurrent = 4 } = options;
  const account = options.account ?? createGaijinAccount({ fetcher, now, log });
  const saved = new Map<string, { answer: Found; at: number }>();
  const names = new Map<string, Names>();
  const avatarCache = new Map<string, { url: string | null; at: number }>();
  const nickCache = new Map<string, { nick: string | null; at: number }>();
  let avatarPublicUids: { uids: string[]; at: number } = { uids: [], at: 0 };
  let avatarWork: Promise<void> | null = null;
  let avatarLastFetched: string | null = null;
  const AVATAR_PUBLIC_SOURCE = 'https://raw.githubusercontent.com/elainasamae/WarThunderUIDGuard/main/data/blacklist.json';
  const AVATAR_FOUND_FOR = 6 * HOUR;
  const AVATAR_MISSING_FOR = 10 * MINUTE;
  const AVATAR_LIST_FOR = 5 * MINUTE;
  const AVATAR_MAX_UIDS = 200;
  const iconToUrl = (block: DataBlock | undefined) => {
    const icon = text(block, 'pilotIcon', 80) ?? text(block, 'icon', 80) ?? text(block, 'iconName', 80);
    return icon && /^[a-z0-9_-]{1,80}$/i.test(icon) ? `https://avatars.warthunder.com/img/${icon}.png` : null;
  };
  const readLiveNick = (block: DataBlock | undefined) => {
    const nick = text(block, 'nick', 64);
    return nick && validNick(nick) ? nick : null;
  };
  async function readPublicBlacklistUids(): Promise<string[]> {
    if (avatarPublicUids.at && now() - avatarPublicUids.at < AVATAR_LIST_FOR) return avatarPublicUids.uids;
    try {
      const response = await fetcher(AVATAR_PUBLIC_SOURCE, {
        headers: { Accept: 'application/json', 'User-Agent': AGENT },
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`HTTP_${response.status}`);
      const data = await response.json() as { Players?: Array<{ Uid?: unknown; uid?: unknown }>; players?: Array<{ Uid?: unknown; uid?: unknown }> };
      const rows = Array.isArray(data?.Players ?? data?.players) ? (data.Players ?? data.players)! : [];
      const uids = rows.map((row) => String(row?.Uid ?? row?.uid ?? '').trim()).filter((uid) => /^\d{3,20}$/.test(uid)).slice(0, AVATAR_MAX_UIDS);
      avatarPublicUids = { uids: [...new Set(uids)], at: now() };
    } catch {
      if (!avatarPublicUids.at) avatarPublicUids = { uids: [], at: now() - AVATAR_LIST_FOR + 60_000 };
    }
    return avatarPublicUids.uids;
  }
  async function readBlacklistUids(env: { DB?: { prepare: (sql: string) => { all: () => Promise<{ results?: Array<{ uid?: unknown; deleted?: unknown }> }> } } } | undefined): Promise<string[]> {
    const uids = new Set<string>();
    const deleted = new Set<string>();
    if (env?.DB) {
      try {
        const [rows, overrides] = await Promise.all([
          env.DB.prepare('SELECT uid FROM blacklist_players LIMIT 5000').all(),
          env.DB.prepare('SELECT uid, deleted FROM blacklist_overrides LIMIT 5000').all(),
        ]);
        for (const row of rows?.results ?? []) {
          const uid = String(row?.uid ?? '').trim();
          if (/^\d{3,20}$/.test(uid)) uids.add(uid);
        }
        for (const row of overrides?.results ?? []) {
          const uid = String(row?.uid ?? '').trim();
          if (!/^\d{3,20}$/.test(uid)) continue;
          if (row?.deleted) deleted.add(uid);
          else uids.add(uid);
        }
      } catch (error) {
        log(JSON.stringify({ event: 'blacklist_avatar_db_failed', reason: error instanceof Error ? error.name : 'Error' }));
      }
    }
    for (const uid of await readPublicBlacklistUids()) uids.add(uid);
    for (const uid of deleted) uids.delete(uid);
    return [...uids].slice(0, AVATAR_MAX_UIDS);
  }
  async function refreshBlacklistAvatars(uids: string[]) {
    const deadline = AbortSignal.timeout(Math.max(timeoutMs * 2.5, 20_000));
    const found = new Map<string, string>();
    const foundNicks = new Map<string, string>();
    let batchOk = false;
    for (let offset = 0; offset < uids.length; offset += 50) {
      const chunk = uids.slice(offset, offset + 50);
      try {
        const block = await char('cln_get_users_terse_info', { usersList: chunk.join(',') }, deadline);
        batchOk = true;
        const scan = (node: DataBlock | undefined) => {
          if (!node) return;
          for (const one of node.children ?? []) {
            if (/^\d{3,20}$/.test(one.name) && chunk.includes(one.name)) {
              const url = iconToUrl(one);
              if (url) found.set(one.name, url);
              const n = readLiveNick(one);
              if (n) foundNicks.set(one.name, n);
            }
          }
        };
        scan(block);
        for (const sub of block?.children ?? []) scan(sub);
      } catch (error) {
        log(JSON.stringify({ event: 'blacklist_avatar_batch_failed', reason: error instanceof Error && /^[A-Z0-9_]{1,60}$/.test(error.message) ? error.message : 'NO_ANSWER' }));
      }
    }
    const missing = uids.filter((uid) => !found.has(uid) || !foundNicks.has(uid)).slice(0, 16);
    for (let offset = 0; offset < missing.length; offset += 2) {
      if (deadline.aborted || pausedUntil > now()) break;
      await Promise.all(missing.slice(offset, offset + 2).map(async (uid) => {
        try {
          if (!batchOk) {
            const card = await char('cln_get_users_terse_info', { usersList: uid }, deadline);
            const node = child(card, uid) ?? child(card?.children?.[0], uid);
            const url = iconToUrl(node);
            if (url) found.set(uid, url);
            const n = readLiveNick(node);
            if (n) foundNicks.set(uid, n);
            if (found.has(uid) && foundNicks.has(uid)) return;
          }
          const answer = await char('ano_get_public_userstat', { userId: uid }, deadline);
          const profile = answer.fields.size || answer.children.length !== 1 ? answer : answer.children[0];
          const url = iconToUrl(profile);
          if (url && !found.has(uid)) found.set(uid, url);
          const n = readLiveNick(profile);
          if (n && !foundNicks.has(uid)) foundNicks.set(uid, n);
        } catch {
          /* Best-effort fallback per UID. */
        }
      }));
    }
    const at = now();
    for (const uid of uids) {
      const url = found.get(uid) ?? null;
      const prev = avatarCache.get(uid);
      if (url) avatarCache.set(uid, { url, at });
      else if (!prev?.url) avatarCache.set(uid, { url: null, at });
      const n = foundNicks.get(uid) ?? null;
      const prevNick = nickCache.get(uid);
      if (n) nickCache.set(uid, { nick: n, at });
      else if (!prevNick?.nick) nickCache.set(uid, { nick: null, at });
    }
    if (found.size > 0 || foundNicks.size > 0) avatarLastFetched = new Date(at).toISOString();
  }
  const pending = new Map<string, Promise<Found | Failure>>();
  const searching = new Map<string, Promise<Names>>();
  let activeSearches = 0;
  const lookupLimit = createLimit(perClient, perMinute, now), searchLimit = createLimit(searchesPerClient, searchesPerMinute, now);
  // During an outage or a refusal nobody asks again for a while: no visitor waits for the timeout in vain.
  let pausedUntil = 0, unanswered = 0, nickServerFrom = 0;
  const pause = (ms: number, reason: string) => {
    if (now() + ms <= pausedUntil) return;
    pausedUntil = now() + ms;
    log(JSON.stringify({ event: 'player_lookup_paused', reason, seconds: Math.round(ms / 1000) }));
  };

  async function send(url: string, init: RequestInit, deadline: AbortSignal) {
    const response = await fetcher(url, {
      ...init,
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.any([deadline, AbortSignal.timeout(timeoutMs)]),
    });
    const bytes = await readBytes(response);
    let json: any = null;
    try {
      if (!isDataBlock(bytes)) json = JSON.parse(Buffer.from(bytes).toString('utf8'));
    } catch {
      /* A page of a gateway. */
    }
    return { status: response.status, bytes, json, wait: Number(response.headers.get('Retry-After')) * 1000 || 0 };
  }

  /** One question to a game service: again at another of its hosts after no answer, and with a new JWT after a refused one. */
  async function ask(hosts: string[], init: (jwt: string) => RequestInit, deadline: AbortSignal) {
    const first = Math.floor(Math.random() * hosts.length);
    let failed = 0, renewed = false;
    while (true) {
      const jwt = await account.token();
      if (!jwt) throw new Error('NO_JWT');
      if (deadline.aborted) throw new Error('TOO_LATE');
      const answer = await send(`${hosts[(first + failed) % hosts.length]}/json`, init(jwt), deadline).catch(() => null);
      if (!answer || answer.status >= 500) {
        // One lost connection is no outage.
        if (!deadline.aborted && ++unanswered >= 2) pause(MINUTE / 2, 'NO_ANSWER');
        if (++failed >= 2 || deadline.aborted) throw new Error('NO_ANSWER');
        continue;
      }
      unanswered = 0;
      if (answer.status === 429) pause(Math.min(Math.max(answer.wait, 5 * MINUTE), HOUR), 'HTTP_429');
      else if (answer.status === 403) pause(5 * MINUTE, 'HTTP_403');
      if (answer.status !== 200) throw new Error(`HTTP_${answer.status}`);
      const refusal = answer.json?.result?.success === false ? String(answer.json.result.error) : null;
      if (!refusal) return answer;
      if (!refusal.includes('TOKEN')) throw new Refusal(refusal);
      account.refused(jwt);
      if (renewed) throw new Error('JWT_REFUSED');
      renewed = true;
    }
  }

  const char = async (action: string, fields: Record<string, string>, deadline: AbortSignal) => {
    const { bytes } = await ask(CHAR_HOSTS, (token) => ({ headers: { 'User-Agent': AGENT, action, token, ...fields } }), deadline);
    try {
      return decodeDataBlock(bytes);
    } catch {
      throw new Error('UNREADABLE_BLOCK');
    }
  };
  const findCachedNames = (key: string): Names | null => {
    const exact = names.get(key);
    if (exact && now() - exact.at < NAMES_FOR) return exact;
    for (let len = key.length - 1; len >= MIN_PREFIX; len--) {
      const broader = names.get(key.slice(0, len));
      if (broader && now() - broader.at < NAMES_FOR && broader.allStored) {
        return { players: broader.players.filter(({ nick }) => nick.toLowerCase().startsWith(key)), complete: true, allStored: true, at: broader.at };
      }
    }
    return null;
  };
  /** Players whose name starts like this, in any case. */
  async function findPlayers(prefix: string, deadline: AbortSignal): Promise<Names> {
    const key = prefix.toLowerCase(), kept = findCachedNames(key);
    if (kept) return kept;
    let work = searching.get(key);
    if (!work) {
      work = ask(CONTACT_HOSTS, (token) => ({
        method: 'POST',
        headers: { 'User-Agent': AGENT, action: 'cln_find_users_by_nick_prefix_json', token, appid: '1067', 'Content-Type': 'application/octet-stream' },
        body: JSON.stringify({ nick: prefix, max_count: MAX_FOUND, ignore_case: true }),
      }), deadline).then(({ json }) => {
        if (!isPlainObject(json)) throw new Error('UNREADABLE_NAMES');
        const entries = Object.entries(json);
        if (entries.some(([uid, nick]) => !/^\d{1,20}$/.test(uid) || typeof nick !== 'string')) throw new Error('UNREADABLE_NAMES');
        const players = entries.flatMap(([uid, nick]) => (typeof nick === 'string' && validNick(nick) ? [{ uid, nick }] : []))
          .sort((a, b) => a.nick.length - b.nick.length || (a.nick < b.nick ? -1 : 1));
        if (entries.length > 0 && players.length === 0) throw new Error('UNREADABLE_NAMES');
        // Kept: the names of the same length, which can be the one looked for, and those that are suggested.
        const same = players.filter(({ nick }) => nick.length <= prefix.length).length;
        const keptPlayers = players.slice(0, Math.max(same, MAX_SUGGESTIONS));
        const complete = players.length < MAX_FOUND;
        const found: Names = { players: keptPlayers, complete, allStored: complete && keptPlayers.length === players.length, at: now() };
        keep(names, key, found);
        return found;
      }).finally(() => searching.delete(key));
      searching.set(key, work);
    }
    return work;
  }
  /** The uid, '' for a name nobody has, null when the nick server gives no answer. */
  async function askNickServer(nickname: string, deadline: AbortSignal) {
    const jwt = await account.token();
    if (!jwt || nickServerFrom > now()) return null;
    const answer = await send(NICK_SERVER, {
      method: 'POST',
      headers: { 'User-Agent': AGENT, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ nicks: [nickname] }),
    }, deadline).catch(() => null);
    const body = answer?.status === 200 && isPlainObject(answer.json) && answer.json.status === 'OK' ? answer.json.result : null;
    if (!isPlainObject(body) || Object.values(body).some((value) => parseUid(value) === null)) {
      // The search finds exact names as well. A refusal here says nothing about the JWT: the game servers judge it.
      nickServerFrom = now() + 5 * MINUTE;
      log(JSON.stringify({ event: 'player_lookup_without_nick_server', reason: answer ? (answer.status === 200 ? 'UNREADABLE_NICK' : `HTTP_${answer.status}`) : 'NO_ANSWER' }));
      return null;
    }
    return Object.hasOwn(body, nickname) ? parseUid(body[nickname]) : '';
  }
  /** "Defyn" and "defyn" are two players: only the exact name is the player, the others are named as similar. */
  async function findPlayer(nickname: string, deadline: AbortSignal): Promise<{ uid: string } | { similar: string[] }> {
    const uid = await askNickServer(nickname, deadline);
    if (uid) return { uid };
    const { players, complete } = await findPlayers(nickname, deadline);
    const exact = players.find(({ nick }) => nick === nickname);
    if (exact) return { uid: exact.uid };
    // Too many names and no word of the nick server: nobody may be called missing.
    if (uid === null && !complete) throw new Error('TOO_MANY_NAMES');
    return { similar: players.filter(({ nick }) => nick.toLowerCase() === nickname.toLowerCase()).map(({ nick }) => nick).slice(0, MAX_SUGGESTIONS) };
  }

  async function retrieve(nickname: string): Promise<Found | Failure> {
    const deadline = AbortSignal.timeout(timeoutMs * 2.25);
    try {
      const player = await findPlayer(nickname, deadline);
      if ('similar' in player) return { missing: 'player', similar: player.similar };
      const [profile, cards] = await Promise.all([
        char('ano_get_public_userstat', { userId: player.uid }, deadline),
        // Only adds the picture where the profile has none.
        char('cln_get_users_terse_info', { usersList: player.uid }, deadline).catch(() => undefined),
      ]);
      const stats = parsePlayerStats(profile, { uid: player.uid, nickname }, child(cards, player.uid) ?? child(cards?.children[0], player.uid), new Date(now()).toISOString());
      if (!stats) throw new Error('UNREADABLE_PROFILE');
      return { stats };
    } catch (error) {
      if (error instanceof Refusal && /^(DECLINE_TO_CREATE_NEW_PROFILE|OBSOLETE_USER_PROFILE|UNKNOWN_USERID)$/.test(error.message)) return { missing: 'profile', similar: [] };
      // Codes only: no nickname and nothing an answer held.
      const reason = error instanceof Error && /^[A-Z0-9_]{1,60}$/.test(error.message) ? error.message : 'NO_ANSWER';
      log(JSON.stringify({ event: 'player_lookup_failed', reason }));
      return { failed: true };
    }
  }

  async function lookup(nickname: string, client = 'unknown'): Promise<(Found & { stale: boolean }) | Failure> {
    const kept = saved.get(nickname);
    const age = kept ? now() - kept.at : Infinity;
    if (kept && age < ('stats' in kept.answer ? FOUND_FOR : MISSING_FOR)) return { ...kept.answer, stale: false };
    const fallback = (answer: Failure) => (kept && 'stats' in kept.answer && age < KEEP_FOR ? { ...kept.answer, stale: true } : answer);
    let work = pending.get(nickname);
    if (!work) {
      if (pausedUntil > now()) return fallback({ failed: true });
      if (pending.size + activeSearches >= concurrent) return fallback({ busy: 2 });
      const wait = lookupLimit(client);
      if (wait) return fallback({ busy: wait });
      work = retrieve(nickname).then((answer) => {
        if (!('failed' in answer) && !('busy' in answer)) keep(saved, nickname, { answer, at: now() });
        return answer;
      }).finally(() => pending.delete(nickname));
      pending.set(nickname, work);
    }
    const answer = await work;
    return 'failed' in answer || 'busy' in answer ? fallback(answer) : { ...answer, stale: false };
  }

  const reply = (body: unknown, status: number, headers: Record<string, string> = {}) =>
    Response.json(body, { status, headers: { 'Cache-Control': 'no-store', Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff', ...headers } });
  const busy = (seconds: number) => reply({ status: 'busy', error: '查询过于频繁，请稍后再试。' }, 429, { 'Retry-After': String(seconds) });
  const unavailable = () => reply({ status: 'unavailable', error: 'Gaijin 接口暂时无法访问，请稍后再试。' }, 503);
  /** The answers that need no upstream: a wrong method, or a server without an account. */
  const refuse = (request: Request) =>
    request.method !== 'GET' ? reply({ status: 'invalid', error: '仅支持 GET 请求。' }, 405, { Allow: 'GET' })
      : account.configured ? null
      : reply({ status: 'not_configured', error: '玩家查询尚未配置：服务器缺少 Gaijin 服务账号。' }, 503);
  const clientOf = (request: Request) => request.headers.get('CF-Connecting-IP') || 'unknown';

  return {
    /** GET /api/uid/avatars: cached public avatars and live nicknames for current blacklist UIDs only. */
    async avatars(request: Request, env?: { DB?: { prepare: (sql: string) => { all: () => Promise<{ results?: Array<{ uid?: unknown; deleted?: unknown }> }> } } }) {
      if (request.method !== 'GET') return reply({ error: '仅支持 GET 请求。' }, 405, { Allow: 'GET' });
      const uids = await readBlacklistUids(env);
      const stale = uids.filter((uid) => {
        const entry = avatarCache.get(uid);
        const nEntry = nickCache.get(uid);
        if (!entry || !nEntry) return true;
        const aExpired = now() - entry.at >= (entry.url ? AVATAR_FOUND_FOR : AVATAR_MISSING_FOR);
        const nExpired = now() - nEntry.at >= (nEntry.nick ? AVATAR_FOUND_FOR : AVATAR_MISSING_FOR);
        return aExpired || nExpired;
      });
      if (stale.length && account.configured && pausedUntil <= now()) {
        if (!avatarWork) {
          avatarWork = refreshBlacklistAvatars(stale).catch(() => undefined).finally(() => { avatarWork = null; });
        }
        await Promise.race([avatarWork, new Promise((resolve) => setTimeout(resolve, 6000))]);
      }
      const avatars: Record<string, string> = {};
      const liveNames: Record<string, string> = {};
      for (const uid of uids) {
        const url = avatarCache.get(uid)?.url;
        if (url) avatars[uid] = url;
        const n = nickCache.get(uid)?.nick;
        if (n) liveNames[uid] = n;
      }
      return Response.json(
        { avatars, names: liveNames, fetchedAt: avatarLastFetched },
        {
          status: 200,
          headers: {
            'Cache-Control': stale.length && !Object.keys(avatars).length && !Object.keys(liveNames).length ? 'no-store' : 'public, max-age=300',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      );
    },
    /** GET /api/player-stats?nickname= */
    async handler(request: Request, env: AccountEnv) {
      const denied = await requireFixedAdmin(request, env);
      if (denied) return denied;
      const nickname = new URL(request.url).searchParams.get('nickname')?.trim() ?? '';
      const refused = refuse(request);
      if (refused?.status === 405) return refused;
      if (!validNick(nickname)) return reply({ status: 'invalid', error: '请输入完整玩家昵称，最多 64 个字符。' }, 400);
      if (refused) return refused;
      const answer = await lookup(nickname, clientOf(request));
      if ('busy' in answer) return busy(answer.busy);
      if ('failed' in answer) return unavailable();
      if ('stats' in answer) return reply({ status: 'available', stale: answer.stale, stats: answer.stats }, 200);
      return answer.missing === 'player'
        ? reply({ status: 'not_found', similar: answer.similar, error: '没有找到使用这个昵称的玩家。昵称区分大小写，请核对拼写。' }, 404)
        : reply({ status: 'no_profile', error: '这个账号没有战争雷霆的游戏数据。' }, 404);
    },
    /** GET /api/player-search?prefix=: nicknames that start like this, for the suggestions while typing. */
    async search(request: Request, env: AccountEnv) {
      const denied = await requireFixedAdmin(request, env);
      if (denied) return denied;
      const prefix = new URL(request.url).searchParams.get('prefix')?.trim() ?? '';
      const refused = refuse(request);
      if (refused?.status === 405) return refused;
      if (!validNick(prefix) || prefix.length < MIN_PREFIX) return reply({ status: 'invalid', error: `请输入昵称开头的至少 ${MIN_PREFIX} 个字符。` }, 400);
      if (refused) return refused;
      const key = prefix.toLowerCase();
      const isCachedOrPending = !!findCachedNames(key) || searching.has(key);
      if (!isCachedOrPending) {
        if (pausedUntil > now()) return unavailable();
        if (pending.size + activeSearches >= concurrent) return busy(2);
        const wait = searchLimit(clientOf(request));
        if (wait) return busy(wait);
      }
      const track = !isCachedOrPending;
      if (track) activeSearches++;
      try {
        const { players } = await findPlayers(prefix, AbortSignal.timeout(timeoutMs * 2.25));
        return reply({ status: 'available', names: players.slice(0, MAX_SUGGESTIONS).map(({ nick }) => nick) }, 200);
      } catch {
        return unavailable();
      } finally {
        if (track) activeSearches--;
      }
    },
  };
}
