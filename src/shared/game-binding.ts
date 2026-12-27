import { serviceMessage } from './service-message';
// A successful read without a binding has nickname: null. A failed read returns no record.
export type GameBinding = { nickname: string | null; boundAt: string | null };

async function call(method: 'GET' | 'PUT' | 'DELETE', body?: { nickname: string }): Promise<GameBinding> {
  const response = await fetch('/api/binding', {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(serviceMessage(data?.error, '操作失败，请稍后重试。'));
  const nickname = data?.nickname;
  if ((nickname !== null && (typeof nickname !== 'string' || !nickname.trim())) ||
      (method === 'PUT' && nickname !== body?.nickname.trim()) ||
      (method === 'DELETE' && nickname !== null))
    throw new Error('暂时无法确认操作结果，请刷新后重试。');
  return { nickname, boundAt: typeof data.boundAt === 'string' ? data.boundAt : null };
}
export const readBinding = () => call('GET').catch(() => null);
export const bindNickname = (nickname: string) => call('PUT', { nickname });
export const unbindNickname = () => call('DELETE');
