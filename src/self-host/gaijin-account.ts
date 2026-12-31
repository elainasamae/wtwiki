// The site's own Gaijin account, which the game servers want for every read, also of public profiles.
// The account comes from the server's environment only (WT_GAIJIN_EMAIL + WT_GAIJIN_PASSWORD, or a ready
// WT_GAIJIN_JWT); password and JWT stay in memory, are sent to Gaijin's hosts only and never logged.
// One login gives a JWT for 30 days (about a day for an account with two-step login). Many logins from one
// address get the address banned, so: one login at a time, kept until it runs out, and growing pauses after a failure.

type Fetcher = typeof fetch;
export type GaijinAccountEnv = Partial<Record<'WT_GAIJIN_EMAIL' | 'WT_GAIJIN_PASSWORD' | 'WT_GAIJIN_JWT', string>>;
type Jwt = { jwt: string; until: number };

const LOGIN = 'https://auth.gaijinent.com/login.php';
const LOGIN_TIMEOUT = 15_000;
const MINUTE = 60_000, HOUR = 60 * MINUTE;
/** A new JWT is fetched this long before the old one runs out. */
const MARGIN = HOUR;
/** A JWT refused this soon after its login would be refused again: no login in between. */
const FRESH = 10 * MINUTE;
// The address or the account is refused: every further attempt makes it worse.
const REFUSED = new Set(['LOGINERROR', 'WRONGEMAIL', 'FROZEN', 'ERASED', 'EXPIRED', 'NOEULA', 'FORBIDDEN', 'NOTFOUND', '2STEP', '2STEPERROR', 'NEED_2STEP']);

/** The life of a JWT, or null for anything else. The signature is checked by Gaijin's servers. */
export function readJwt(text: string | undefined): Jwt | null {
  const jwt = text?.trim() ?? '';
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jwt)) return null;
  try {
    const { exp } = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
    return Number.isFinite(exp) ? { jwt, until: exp * 1000 } : null;
  } catch {
    return null;
  }
}

/** Only the words Gaijin uses as codes reach the log. */
const code = (value: unknown) => (typeof value === 'string' && /^[A-Z0-9_]{1,60}$/.test(value) ? value : 'UNKNOWN');

export function createGaijinAccount(
  options: { env?: GaijinAccountEnv; fetcher?: Fetcher; now?: () => number; log?: (line: string) => void; renewBeforeMs?: number } = {},
) {
  const { env = process.env as GaijinAccountEnv, fetcher = fetch, now = Date.now, log = console.warn } = options;
  const email = env.WT_GAIJIN_EMAIL?.trim() ?? '', password = env.WT_GAIJIN_PASSWORD ?? '';
  const canLogin = !!email && !!password;
  const hasJwt = !!env.WT_GAIJIN_JWT?.trim();
  let current = readJwt(env.WT_GAIJIN_JWT);
  let margin = MARGIN;
  let pending: Promise<void> | null = null;
  let failures = 0, failedAt = -Infinity, pausedUntil = 0, mintedAt = -Infinity;
  const tell = (event: string, fields: Record<string, unknown> = {}) => log(JSON.stringify({ event: `gaijin_account_${event}`, ...fields }));
  if (hasJwt && !current) tell('jwt_unreadable');
  else if (!canLogin && current && now() >= current.until) tell('jwt_expired');

  /** No login for `first`, twice as long after each further failure up to `most`, and at least as long as asked for. */
  function pause(reason: string, first: number, most: number, asked = 0) {
    const ms = Math.max(Math.min(first * 2 ** failures, most), Math.min(asked, 24 * HOUR));
    failures++;
    failedAt = now();
    pausedUntil = now() + ms;
    tell('login_paused', { reason, seconds: Math.round(ms / 1000) });
  }
  async function login() {
    // The JWT of the last login worked for a while: what failed before it no longer counts.
    if (mintedAt > failedAt && now() - mintedAt >= FRESH) failures = 0;
    let status = 0, answer: { status?: unknown; error?: unknown; jwt?: unknown } | null = null, wait = 0;
    try {
      const response = await fetcher(LOGIN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ login: email, password, v: '2', game: 'wt', gapp_id: '50278' }).toString(),
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(LOGIN_TIMEOUT),
      });
      status = response.status;
      wait = Number(response.headers.get('Retry-After')) * 1000 || 0;
      answer = await response.json();
    } catch {
      /* No answer, or a page instead of one: told by the status below. */
    }
    const next = answer?.status === 'OK' && typeof answer.jwt === 'string' ? readJwt(answer.jwt) : null;
    if (next && next.until > now()) {
      current = next;
      mintedAt = now();
      // Market operators can renew before the old extension would prompt. Never make a
      // short-lived grant immediately due again, even if its whole lifetime is under a day.
      margin = Math.min(options.renewBeforeMs ?? MARGIN, (next.until - mintedAt) / 4);
      tell('login', { validForHours: Math.round((next.until - now()) / HOUR) });
      return;
    }
    const refusal = code(answer?.error) === 'IP_ADDRESS_FORBIDDEN' ? 'IP_ADDRESS_FORBIDDEN' : code(answer?.status);
    const reason = !status ? 'NO_ANSWER' : status === 200 ? refusal : `HTTP_${status}`;
    if (status === 429 || status === 403 || refusal === 'IP_ADDRESS_FORBIDDEN') pause(reason, 15 * MINUTE, 12 * HOUR, wait);
    else if (REFUSED.has(refusal)) pause(reason, HOUR, 24 * HOUR);
    else pause(reason, MINUTE, HOUR, wait);
  }

  return {
    get configured() {
      return canLogin || (!!current && now() < current.until);
    },
    /** The JWT for the next request, or null while there is none to be had. */
    async token(): Promise<string | null> {
      if (current && now() < current.until - margin) return current.jwt;
      if (canLogin && (pending || now() >= pausedUntil)) await (pending ??= login().finally(() => (pending = null)));
      return current && now() < current.until ? current.jwt : null;
    },
    /** A server refused this JWT. The next request logs in again, but not right after a login. */
    refused(jwt: string) {
      if (current?.jwt !== jwt) return;
      current = null;
      if (now() - mintedAt < FRESH) pause('NEW_JWT_REFUSED', FRESH, 12 * HOUR);
      else tell('jwt_refused');
    },
  };
}
export type GaijinAccount = ReturnType<typeof createGaijinAccount>;
