import test from 'node:test';import assert from 'node:assert/strict';import {classify} from '../tools/download-routing/policy.mjs';
test('official YUP inventory redirect remains routable without allowing hostname lookalikes',()=>{
assert.equal(classify(new URL('https://aws-yup-distr-04.gaijinent.com/b74aa92e57eaa6a5ad6d0447405ca466b81c56d4.yup')),'source');
for(const url of ['http://aws-yup-distr-04.gaijinent.com/file.yup','https://aws-yup-distr-04.gaijinent.com.evil.test/file.yup','https://evil-gaijinent.com/file.yup','https://aws-yup-distr-04.gaijinent.com:8443/file.yup'])assert.throws(()=>classify(new URL(url)));
});
test('the hosts of the player lookup are routable, hostname lookalikes are not', () => {
  for (const url of ['https://auth.gaijinent.com/login.php', 'https://nick-server.gaijin.net/public/resolve/nicks', 'https://contact-proxy-01.gaijin.net/json', 'https://char-lw-nl-005-5.warthunder.com/json'])
    assert.equal(classify(new URL(url)), 'source');
  for (const url of ['http://auth.gaijinent.com/', 'https://auth.gaijinent.com.evil.test/', 'https://evil-auth.gaijinent.com/', 'https://char-dev-005-2.warthunder.com/json', 'https://thunderskill.com/'])
    assert.throws(() => classify(new URL(url)));
});
