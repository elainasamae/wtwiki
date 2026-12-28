import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readReplayResponse, readReplayStream } from '../src/replays/client-response';
import { fetchReplayTracks } from '../src/replays/tracks-client';
test('replay client rejects gateway HTML with a Chinese timeout message instead of parsing it', async () => {
  await assert.rejects(
    readReplayResponse(
      new Response('<html>Gateway Time-out</html>', {
        status: 504,
        headers: { 'Content-Type': 'text/html' },
      }),
    ),
    /读取回放超时/,
  );
  await assert.rejects(
    readReplayResponse(
      new Response('<html>Bad Gateway</html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      }),
    ),
    /服务暂时不可用/,
  );
});
test('replay client preserves structured authorization and busy errors', async () => {
  for (const [status, message] of [
    [503, '官网登录态已过期'],
    [429, '正在读取回放事件'],
  ] as const)
    await assert.rejects(
      readReplayResponse(Response.json({ error: message }, { status })),
      (e: Error) => e.message === message,
    );
  assert.deepEqual(await readReplayResponse(Response.json({ items: [] })), { items: [] });
});
test('empty, malformed, null and array JSON cannot pass as successful replay data', async () => {
  for (const body of ['', '<html>error</html>', 'null', '[]'])
    await assert.rejects(
      readReplayResponse(new Response(body, { headers: { 'Content-Type': 'application/json' } })),
      /无效数据/,
    );
});
test('Safari DOMException SyntaxError is normalized while aborts remain cancellable', async () => {
  const response = Response.json({});
  response.json = async () => {
    throw new DOMException('The string did not match the expected pattern.', 'SyntaxError');
  };
  await assert.rejects(readReplayResponse(response), /无效数据/);
  response.json = async () => {
    throw new DOMException('aborted', 'AbortError');
  };
  await assert.rejects(readReplayResponse(response), (e: Error) => e.name === 'AbortError');
});

test('replay error bodies keep user messages but not filesystem or parser diagnostics', async () => {
  for (const error of ['Bad Gateway', '目录 C:\\site\\private.db', '读取 tree-data.json 失败', 'ENOENT', 'bad\n at handler:5', '/var/replays', '  ', '<html>']) {
    await assert.rejects(readReplayResponse(Response.json({ error }, { status: 503 })), /服务暂时不可用/);
  }
});

const headers = { 'Content-Type': 'application/x-ndjson' };

test('stream and track errors use translatable messages even for gateway or browser failures', async (t) => {
  const line = '{"type":"error","error":"Service Unavailable"}\n';
  await assert.rejects(readReplayStream(new Response(line, { headers }), () => {}), /回放查询服务暂时不可用/);
  const request = t.mock.method(globalThis, 'fetch', async (): Promise<Response> => { throw new TypeError('Failed to fetch'); });
  const read = () => fetchReplayTracks('123456', () => {});
  await assert.rejects(read(), /回放读取失败/);
  for (const body of [line, '无效 JSON\n', 'null\n']) {
    request.mock.mockImplementation(async () => new Response(body, { headers }));
    await assert.rejects(read(), /回放读取失败/);
  }
  request.mock.mockImplementation(async () => Response.json({ error: '正在解析其他回放，请稍后再试。' }, { status: 429 }));
  await assert.rejects(read(), /正在解析其他回放/);
});

test('an interrupted track reader releases its stream and keeps user cancellation distinct', async (t) => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"progress":1}\nbroken\n')); },
    cancel() { cancelled = true; },
  });
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(body, { headers }));
  const progress: number[] = [];
  await assert.rejects(fetchReplayTracks('123456', n => progress.push(n)), /回放读取失败/);
  assert.deepEqual(progress, [1]);
  assert.equal(cancelled, true);
  const controller = new AbortController();
  controller.abort();
  request.mock.mockImplementation(async () => { throw controller.signal.reason; });
  await assert.rejects(fetchReplayTracks('123456', () => {}, false, controller.signal), { name: 'AbortError' });
});
