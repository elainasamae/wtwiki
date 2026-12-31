// A dedicated browser holds the site's own login. Neither the profile nor response
// cookies cross the worker boundary. Only the three read operations below are exposed.
const official = 'https://warthunder.com';
const signIn = 'https://login.gaijin.net';
export const home = '/en/tournament/replay/';
export const list = '/en/api/replay';
const probe = {
  gameMode: ['arcade','realistic','simulation'], techType: 'all', gameType: 'randomBattle',
  findMissionValue: '', findUserValue: 'popPower', findUserType: 'USERNAME',
  isUserOwnReplays: false, rankRange: '', timeRangeFrom: '', timeRangeTo: '',
  timeRangeFromDay: 8, timeRangeFromMonth: 2, timeRangeFromTime: '10:00',
  timeRangeToDay: 10, timeRangeToMonth: 5, timeRangeToTime: '14:00', limit: 1, page: 1,
};

export function allowed(method, path, body) {
  if (method === 'GET') return !body && (path === home || /^\/en\/api\/replay\/(?:\d{1,20}|[0-9a-f]{16})$/.test(path));
  if (method !== 'POST' || path !== list || !body || body.length > 16384) return false;
  try {
    const q = JSON.parse(body);
    return q?.gameType === 'randomBattle' && q.isUserOwnReplays === false &&
      Number.isInteger(q.page) && q.page > 0 && Number.isInteger(q.limit) && q.limit > 0 && q.limit <= 100 &&
      Array.isArray(q.gameMode) && q.gameMode.every(mode => probe.gameMode.includes(mode)) &&
      Object.keys(q).every(k => Object.hasOwn(probe, k) && (k === 'gameMode' || typeof q[k] === typeof probe[k]));
  } catch { return false; }
}

export async function read(context, path, body) {
  const r = await context.request.fetch(official + path, {
    method: body ? 'POST' : 'GET', maxRedirects: 0, timeout: 10000,
    headers: { Referer: official + home, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    data: body || undefined,
  });
  try {
    const status = r.status();
    if (status === 401 || (status >= 300 && status < 400)) return { status: 401 };
    if (status !== 200 || path === home) return { status };
    const raw = await r.body();
    if (raw.length > 1048576) return { status: 502 };
    const data = JSON.parse(raw.toString());
    if (path === list) {
      if (!Array.isArray(data?.items) || !(Number.isFinite(data.limit) && data.limit > 0))
        return { status: 502, invalid: true };
    } else if (!data || typeof data !== 'object' || Array.isArray(data)) return { status: 502 };
    // Preserve 64-bit sessionId and userId in the original JSON.
    return { status, raw };
  } finally { await r.dispose(); }
}

export async function verify(context) {
  const page = await read(context, home);
  if (page.status !== 200) return page.status;
  const result = await read(context, list, JSON.stringify(probe));
  if (result.status !== 200) return result.status;
  const { items } = JSON.parse(result.raw.toString());
  if (items.length && (!items[0]?.sessionId || !items[0]?.missionName)) return 502;
  return 200;
}

async function blocked(page) {
  const text = await page.locator('body').innerText({ timeout: 4000 });
  return /captcha|two.step|two.factor|verification code|enter (the )?code|confirm (the )?(login|sign.in)|check your e.mail|not a robot|unusual traffic|access denied|too many attempts|incorrect password|verify.{0,20}human/i.test(text)
    || await page.locator('iframe[src*="captcha"]:visible,input[autocomplete="one-time-code"]:visible').count() > 0;
}

export async function authorize(context, credentials, guard) {
  const page = await context.newPage();
  const onLogin = () => {
    const url = new URL(page.url());
    return url.origin === signIn && url.pathname === '/en/sso/reLogin/';
  };
  try {
    // Limit top-level navigations and submissions to official SSO and the game site.
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      if ((req.isNavigationRequest() && req.frame() === page.mainFrame()) || req.method() === 'POST') {
        if (![signIn, official].includes(url.origin)) return route.abort();
      }
      return route.fallback();
    });
    const response = await page.goto(official + home, { waitUntil:'domcontentloaded', timeout: 25000 });
    if (!response?.ok()) return 'unavailable';
    if (onLogin()) {
      if (!credentials.email || !credentials.password || !guard.permitted()) return 'needs_attention';
      const email = page.getByPlaceholder('E-mail', { exact: true });
      const password = page.locator('input[type=password]:visible');
      const submit = page.getByRole('button', { name: /^log in$/i });
      await email.waitFor({ state:'visible', timeout: 6000 }).catch(() => {});
      if (!onLogin() || await blocked(page) || !await email.isVisible() || !await password.isVisible() ||
          await submit.count() !== 1) return 'needs_attention';
      if (!onLogin()) return 'needs_attention';
      await email.fill(credentials.email);
      if (!onLogin()) return 'needs_attention';
      await password.fill(credentials.password);
      if (!onLogin() || await blocked(page)) return 'needs_attention';
      // A failed or interrupted submission locks out further submissions across restarts.
      guard.beforeSubmit();
      await submit.click({ timeout: 8000 });
      await page.waitForURL(url => url.origin === official, {timeout: 25000, waitUntil: 'domcontentloaded'}).catch(() => {});
    }
    const landing = new URL(page.url()).origin;
    if (landing !== official && (landing !== signIn || await blocked(page))) return 'needs_attention';
    // SSO may finish at the home page. Confirm the real API instead of trusting the landing URL.
    const result = await verify(context);
    if (result === 200) return 'ready';
    return result === 401 ? 'needs_attention' : 'unavailable';
  } finally { await page.close().catch(() => {}); }
}

export function maintenance({ context, credentials, guard, log, now = Date.now }) {
  let state = 'starting', next = 0, pending, generation = 0, failures = 0;
  const minute = 60000;
  function publish(value) {
    if (state !== value) log('replay web: ' + value);
    state = value;
  }
  async function check() {
    let outcome;
    try {
      const status = await verify(context);
      if (status === 200) outcome = 'ready';
      else if (status === 401 && guard.permitted()) outcome = await authorize(context, credentials, guard);
      else outcome = status === 401 ? 'needs_attention' : 'unavailable';
      if (outcome === 'ready') guard.success();
    } catch { outcome = 'unavailable'; }
    if (outcome !== 'ready' && guard.locked()) outcome = 'needs_attention';
    failures = outcome === 'ready' ? 0 : Math.min(4, failures + 1);
    next = now() + minute * (outcome === 'ready' ? 45 : outcome === 'needs_attention' ? 60 : 10 * 2 ** (failures - 1));
    generation++;
    publish(outcome);
  }
  function tick() {
    if (pending) return pending;
    if (now() < next) return Promise.resolve();
    pending = check().finally(() => { pending = undefined; });
    return pending;
  }
  return {
    tick,
    state: () => state,
    async query(method, path, body) {
      if (!allowed(method, path, body)) return {status:400};
      if (state !== 'ready') return {status:503};
      const epoch = generation;
      const result = await read(context, path, body);
      if (epoch === generation && state === 'ready' && (result.status === 401 || result.invalid)) {
        publish('checking');
        next = 0;
        void tick();
        return {status:503};
      }
      return result;
    },
  };
}
