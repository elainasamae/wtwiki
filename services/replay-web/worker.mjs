import { createServer } from 'node:http';
import { chmodSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { maintenance, list } from './session.mjs';

const dir = process.env.STATE_DIRECTORY;
const socket = process.env.RUNTIME_DIRECTORY + '/read.sock';
const marker = dir + '/sign-in.json';
const credentials = { email: process.env.WT_GAIJIN_EMAIL, password: process.env.WT_GAIJIN_PASSWORD };
delete process.env.WT_GAIJIN_EMAIL;
delete process.env.WT_GAIJIN_PASSWORD;
let record = { pending:false, last:0 };
try {
  record = JSON.parse(readFileSync(marker,'utf8'));
  if (!Number.isFinite(record?.last) || typeof record.pending !== 'boolean') throw Error('invalid marker');
} catch(e) { if (e.code !== 'ENOENT') throw Error('Cannot load sign-in status'); }
function save(pending) {
  const last = pending ? Date.now() : record.last;
  writeFileSync(marker+'.tmp', JSON.stringify({pending,last}), {mode:0o600});
  renameSync(marker+'.tmp', marker);
  record = {pending,last};
}
const guard = {
  permitted: () => !record.pending && Date.now() - record.last >= 6 * 3600000,
  locked: () => record.pending,
  beforeSubmit: () => save(true),
  success: () => { if (record.pending) save(false); },
};
const context = await chromium.launchPersistentContext(dir + '/profile', {
  chromiumSandbox:true, headless:true, locale:'en-US', timeout:20000,
  env: { HOME:dir, LANG:'C.UTF-8', PATH:'/usr/bin:/bin', LD_LIBRARY_PATH:process.cwd()+'/lib/usr/lib64' },
});
let stopping = false;
context.on('close', () => { if (!stopping) process.exit(1); });
const session = maintenance({context, credentials, guard, log:console.log});
let busy = 0, reported = false;
const server = createServer(async (req, res) => {
  const send = (status, data) => {
    if (res.destroyed || res.headersSent) return;
    res.writeHead(status, {'Cache-Control':'no-store', 'Content-Type':'application/json', 'X-Replay-State':session.state()});
    res.end(data);
  };
  if (req.url === '/health' && req.method === 'GET') return send(200, JSON.stringify({state:session.state()}));
  if (busy >= 24 || stopping) return send(503);
  busy++;
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 16384) return send(413);
      chunks.push(chunk);
    }
    const result = await session.query(req.method, req.url, Buffer.concat(chunks).toString('utf8'));
    if (!reported && result.status === 200 && req.url === list) {
      reported = true;
      console.log('replay web: first list served');
    }
    send(result.status,result.raw);
  } catch { send(502); }
  finally { busy--; }
});
server.requestTimeout = 15000;
server.headersTimeout = 5000;
rmSync(socket,{force:true});
server.listen(socket, () => chmodSync(socket,0o660));
const interval = setInterval(() => void session.tick(),60000);
for (const signal of ['SIGTERM','SIGINT']) process.once(signal, async () => {
  stopping = true;
  clearInterval(interval);
  server.close();
  await context.close();
  process.exit(0);
});
await session.tick();
