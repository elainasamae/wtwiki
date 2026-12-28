// Gaijin's services as the player lookup sees them, for the tests: login, nick server, contact proxy and char server.
// The profile has the shape of a real one (WT_KNOWLEDGE_DOCS 05, section 3.1) with made-up figures.
import { fat, type Block } from './data-block';

export const jwt = (until: number, id = '1') =>
  ['{"alg":"RS256"}', JSON.stringify({ uid: id, exp: Math.floor(until / 1000) }), 'signature'].map((part) => Buffer.from(part).toString('base64url')).join('.');

const unit = (timePlayed: number, respawns: number, air_kills = 0, ground_kills = 0, naval_kills = 0): Block => ({ timePlayed, respawns, air_kills, ground_kills, naval_kills, air_kills_ai: 9999 });
export const profile = (nick: string, uid: string, change: Block = {}): Block => ({
  userid: uid, nick, clanId: '1001', clanTag: '╂TEST╂', clanName: 'Test Squadron', clanType: 0,
  lastDay: 1_798_300_000, registerDay: 1_400_000_000, exp: 1_100_000, title: 'title_flying_ace', titles: { name: ['title_flying_ace', 'title_other'] },
  icon: 'cardicon_24', penaltyStatus: 'CLEAN',
  unitsPerCountry: { country_usa: { numUnits: 40, numEliteUnits: 7 }, country_ussr: { numUnits: 120, numEliteUnits: 30 }, country_japan: { numUnits: 0, numEliteUnits: 0 } },
  summary: {
    pvp_played: {
      arcade: { missionsComplete: 200, victories: 110, fighter: unit(36_000, 300, 250, 40), tank: unit(7200, 90, 3, 120) },
      realistic: { missionsComplete: 1000, victories: 480, fighter: unit(90_000, 400, 500, 20), assault: unit(9000, 50, 5, 80), helicopter: unit(1800, 10, 1, 9), tank: unit(720_000, 2500, 30, 3000), SPAA: unit(18_000, 100, 90, 10), destroyer: unit(3600, 12, 2, 0, 15) },
      hardcore: { missionsComplete: 0, victories: 0 },
    },
    skirmish_played: { arcade: { missionsComplete: 7, victories: 7 } },
  },
  leaderboard: { historical: { value_total: { deaths: { value_total: 2222, idx: -1 } } }, air_realistic: { value_total: { deaths: { value_total: 5, idx: -1 } } } },
  userstat: { arcade: { total: { p_51: { flyouts: 200, deaths: 150 }, t_34: { flyouts: 190, deaths: 160 } } } },
  unlocks: { some_medal: { type: 'medal', stage: 1 } },
  ...change,
});

type Asked = { service: 'login' | 'nick' | 'search' | 'profile' | 'card'; about: string; host: string; token: string };
type Answer = Response | Promise<Response> | undefined;
export const refusal = (error: string) => Response.json({ result: { success: false, error } });

/** `players`: the accounts there are. `answer` can take over any question. */
export function createGaijin(options: { players?: Record<string, string>; now?: () => number; answer?: (asked: Asked) => Answer; profiles?: Record<string, Block> } = {}) {
  const { players = { 1001: 'popPower', 1002: 'poppower', 1003: 'popPower2', 1004: 'Pilot@live' }, now = Date.now, profiles = {} } = options;
  const asked: Asked[] = [], errors: string[] = [];
  let logins = 0;
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input)), headers = new Headers(init.headers), body = typeof init.body === 'string' ? init.body : '';
    const expect = (right: unknown, what: string) => { if (!right) errors.push(`${url.host}: ${what}`); };
    expect(init.redirect === 'error' && init.credentials === 'omit' && init.signal, 'request options');
    expect(!headers.has('Cookie') && !url.search, 'no cookie and nothing in the address');
    const question = (service: Asked['service'], about: string, token: string) => {
      const one = { service, about, host: url.host, token };
      asked.push(one);
      return options.answer?.(one);
    };
    if (url.href === 'https://auth.gaijinent.com/login.php') {
      const form = new URLSearchParams(body);
      expect(init.method === 'POST' && form.get('v') === '2' && form.get('login') && form.get('password'), 'login form');
      const taken = question('login', '', '');
      return taken ?? Response.json({ status: 'OK', jwt: jwt(now() + 30 * 86400_000, String(++logins)), token: 'session', token_exp: 3600 });
    }
    if (url.href === 'https://nick-server.gaijin.net/public/resolve/nicks') {
      const nick = JSON.parse(body).nicks[0];
      const found = Object.entries(players).find(([, name]) => name === nick);
      return question('nick', nick, headers.get('Authorization')!.replace('Bearer ', '')) ?? Response.json({ status: 'OK', result: found ? { [nick]: Number(found[0]) } : {} });
    }
    const token = headers.get('token') ?? '', action = headers.get('action');
    if (/^contact-proxy-0[12]\.gaijin\.net$/.test(url.host) && url.pathname === '/json' && action === 'cln_find_users_by_nick_prefix_json') {
      const { nick, max_count, ignore_case } = JSON.parse(body);
      expect(init.method === 'POST' && max_count === 500 && ignore_case === true && headers.get('appid') === '1067' && headers.get('Content-Type') === 'application/octet-stream', 'search form');
      return question('search', nick, token) ?? Response.json(Object.fromEntries(Object.entries(players).filter(([, name]) => name.toLowerCase().startsWith(nick.toLowerCase()))));
    }
    if (/^char-lw-nl-005-[2-5]\.warthunder\.com$/.test(url.host) && url.pathname === '/json') {
      expect((init.method ?? 'GET') === 'GET' && !body, 'a read has no body');
      if (action === 'ano_get_public_userstat') {
        const uid = headers.get('userId')!;
        return question('profile', uid, token) ?? (players[uid as never] ? new Response(fat(profiles[uid] ?? profile(players[uid as never], uid))) : refusal('DECLINE_TO_CREATE_NEW_PROFILE'));
      }
      if (action === 'cln_get_users_terse_info') {
        const uid = headers.get('usersList')!;
        return question('card', uid, token) ?? new Response(fat({ [uid]: { nick: players[uid as never], pilotIcon: 'cardicon_77', title: 'title_flying_ace' } }));
      }
    }
    errors.push(`unexpected request to ${url.host}${url.pathname}`);
    throw new TypeError('fetch failed');
  }) as typeof fetch;
  return { fetcher, asked, errors, count: (service: Asked['service']) => asked.filter((one) => one.service === service).length };
}
