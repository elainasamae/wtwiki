import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed, maintenance, home, list, verify } from '../services/replay-web/session.mjs';

const official = 'https://warthunder.com';
const login = 'https://login.gaijin.net/en/sso/reLogin/';
const valid = '{"items":[{"sessionId":8278619900505222289,"missionName":"sample"}],"limit":1}';

function mock() {
  const s = { now:0, signed:false, pending:false, challenge:false, submissions:0, fills:0, calls:0,
    landing:official + '/en/', status:0, body:valid, log:[], closed:0 };
  const field = {
    count: async () => 1, isVisible:async () => true, waitFor:async () => {},
    fill:async () => { s.fills++; },
    click:async () => {
      assert.ok(s.pending);
      s.submissions++;
      s.signed = s.accept !== false;
      s.url = s.signed ? s.landing : login;
    },
  };
  const page = {
    route:async () => {}, goto:async () => { s.url = s.destination || login; return {ok:() => true}; },
    url:() => s.url, getByPlaceholder:() => field, getByRole:() => field, waitForURL:async () => {},
    locator: selector => selector==='body' ? { innerText: async () => s.challenge ? 'Enter the verification code' : 'Log in' } :
      selector.includes('iframe') ? { count:async () => 0 } : field,
    close:async () => { s.closed++; },
  };
  const context = {
    newPage:async () => page,
    request:{ fetch:async (url, options) => {
      s.calls++;
      assert.equal(options.maxRedirects,0);
      assert.equal(new URL(url).origin,official);
      assert.ok(!options.headers.Cookie && !options.headers.Authorization);
      return { status:() => s.status || (s.signed ? 200 : 302), body:async () => Buffer.from(s.body), dispose:async () => {} };
    }},
  };
  const guard = { permitted:() => !s.pending, locked:() => s.pending,
    beforeSubmit:() => { s.pending=true; }, success:() => { s.pending=false; } };
  const start = () => maintenance({context,credentials:{email:'a@example.test',password:'fake-only'},guard,now:() => s.now,log:line=>s.log.push(line)});
  return {s,start,context};
}
test('server login accepts a different official landing page only after a real list check', async () => {
  const {s,start} = mock();
  const w = start();
  await Promise.all(Array.from({length:8},()=>w.tick()));
  assert.equal(w.state(),'ready');
  assert.equal(s.submissions,1);
  assert.equal(s.pending,false);
  assert.equal(s.closed,1);
  const details=await w.query('GET',list+'/123','');
  assert.equal(details.raw.toString(),valid);
  s.now+=45*60000;
  await w.tick();
  assert.equal(s.submissions,1);
  s.signed=false;
  const events=await Promise.all([w.query('GET',home,''),w.query('GET',home,'')]);
  assert.equal(events[0].status,503);
  await w.tick();
  assert.equal(w.state(),'ready');
  assert.equal(s.submissions,2);
  assert.doesNotMatch(s.log.join(' '),/fake-only|example.test/);
});
test('no sign-in attempt on challenge, untrusted redirect, rate limit, refusal or malformed data', async () => {
  for (const opts of [{challenge:true},{destination:'https://login.gaijin.net.example.test/en/sso/reLogin/'},
    {status:429},{status:403},{status:500},{signed:true,body:'{"limit":0,"items":[]}'}]) {
    const {s,start}=mock();
    Object.assign(s,opts);
    const w=start();
    await w.tick();
    assert.notEqual(w.state(),'ready');
    assert.equal(s.submissions,0);
    assert.equal(s.fills,0);
  }
});
test('an unsuccessful submission is not repeated after restart or on a timer', async () => {
  const {s,start}=mock();
  s.accept=false;
  let w=start();
  await w.tick();
  assert.equal(w.state(),'needs_attention');
  assert.equal(s.pending,true);
  w=start();
  await w.tick();
  s.now+=86400000;
  await w.tick();
  assert.equal(s.submissions,1);
  assert.equal((await w.query('GET',home,'')).status,503);
  s.signed=true;
  s.now+=3600000;
  await w.tick();
  assert.equal(w.state(),'ready');
  assert.equal(s.pending,false);
});
test('an interrupted verification cannot trust a pseudo-empty response', async () => {
  const {s,start,context}=mock();
  s.body='{"limit":0,"items":[]}';
  const w=start();
  await w.tick();
  assert.equal(w.state(),'needs_attention');
  assert.equal(s.pending,true);
  assert.equal(await verify(context),502);
});
test('the read-only channel only accepts replay pages, details and public searches', () => {
  const search={gameType:'randomBattle',gameMode:['realistic'],isUserOwnReplays:false,limit:5,page:1};
  assert.ok(allowed('POST',list,JSON.stringify(search)));
  for (const path of ['https://evil.test',list+'/1?x=1',list+'/../account',home+'?x=1','/en/profile/'])
    assert.equal(allowed('GET',path,''),false);
  for (const invalid of [{limit:500},{page:0},{isUserOwnReplays:true},{action:'write'},{gameMode:['bad']}])
    assert.equal(allowed('POST',list,JSON.stringify({...search,...invalid})),false);
  assert.equal(allowed('POST',home,'{}'),false);
});
