import type { AccountEnv } from '../../src/accounts/server';

export const playerSession = 'a'.repeat(64);
export const playerCookie = `__Host-wt_session=${playerSession}`;

export function playerAccounts(username = 'admin', role = 'admin'): AccountEnv {
  return {
    ACCOUNT_API_URL: 'https://accounts.test',
    ACCOUNT_API_KEY: 'fixture-key',
    ACCOUNT_FETCH: async (url, init) => {
      const valid = String(url) === 'https://accounts.test/v1/session' &&
        new Headers(init?.headers).get('X-Session-Token') === playerSession;
      return Response.json({ user: valid ? { id: '1', username, role } : null });
    },
  };
}
