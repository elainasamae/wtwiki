import { request } from 'node:http';

// Only a path and the public replay search body go over the local socket. Neither
// login headers nor Set-Cookie responses travel between the two processes.
export function createReplayWeb(socketPath: string) {
  let state = 'starting';
  const states = ['ready', 'starting', 'checking', 'unavailable', 'needs_attention'];
  return {
    get state() { return state; },
    async read(url: URL, options?: RequestInit): Promise<Response | null> {
      if (url.origin !== 'https://warthunder.com' || url.search || url.hash || url.username || url.password ||
          !/^\/en\/(?:tournament\/replay\/|api\/replay(?:\/(?:\d{1,20}|[a-f0-9]{16}))?)$/.test(url.pathname))
        throw new Error('UNEXPECTED_AUTH_DESTINATION');
      const method = options?.method ?? 'GET';
      const body = options?.body ?? '';
      if (typeof body !== 'string' || body.length > 16384 ||
          (url.pathname === '/en/api/replay' ? method !== 'POST' : method !== 'GET' || body !== ''))
        throw new Error('UNEXPECTED_REPLAY_REQUEST');
      const signal = options?.signal ?? undefined;
      signal?.throwIfAborted();
      try {
        const response = await new Promise<Response | null>((resolve, reject) => {
          const req = request({ socketPath, method, path: url.pathname, signal, agent:false }, res => {
            const chunks: Buffer[] = [];
            let size = 0;
            res.on('error', reject);
            res.on('data', (chunk: Buffer) => {
              size += chunk.length;
              if (size > 1048576) res.destroy(new Error('REPLAY_TOO_LARGE'));
              else chunks.push(chunk);
            });
            res.on('end', () => {
              const status = res.statusCode ?? 503;
              const mode = res.headers['x-replay-state'];
              state = typeof mode === 'string' && states.includes(mode) ? mode : 'unavailable';
              if (status === 503 || status === 401 || status === 502) return resolve(null);
              if (status !== 200) return resolve(new Response(null, { status }));
              resolve(new Response(size ? Buffer.concat(chunks) : null, {
                headers: { 'Content-Type': 'application/json' },
              }));
            });
          });
          req.on('error', reject);
          req.setTimeout(11500, () => req.destroy(new Error('REPLAY_WEB_TIMEOUT')));
          req.end(body);
        });
        return response;
      } catch {
        signal?.throwIfAborted();
        state = 'unavailable';
        return null;
      }
    },
  };
}
export type ReplayWeb = ReturnType<typeof createReplayWeb>;
