import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import { accepts, ratings, proceeds, validDifficulty } from '../src/shared/player-tools';
import { marketFees } from '../src/self-host/market-fees';
import { bindingsForSkin, userFiles } from '../src/paint/user-skins';

test('BR steps cover the highest vehicle, inclusive map intervals and singletons', () => {
  assert.equal(ratings.at(-1),'15.3');
  assert(!ratings.includes('5.5'));
  assert(accepts('4.3–6.7','6.7'));
  assert(accepts('6.7+','13.7'));
  assert(accepts('6.7','6.7'));
  assert(!accepts('6.7','7.0'));
  assert(!accepts('暂无样本','1.0'));
  assert(accepts(undefined,''));
  assert.equal(validDifficulty('other'),'realistic');
  assert.equal(validDifficulty('simulation'),'simulation');
});

test('sale net uses per-unit GJN rounding and missing rates are not guessed', () => {
  assert.equal(proceeds(1.03,1500),.87);
  assert.equal(proceeds(5,1500),4.25);
  assert.equal(proceeds(5,6500),1.75);
  assert.equal(proceeds(null,1500),null);
  assert.equal(proceeds(8,undefined),null);
});

test('a product lookup combines the two fees and coalesces repeat requests',async()=>{
  const calls:string[]=[];
  const fees=marketFees(async (action,p)=>{
    calls.push(action);
    if(action==='cln_market_info')return {marketFee:.05};
    assert.equal(p.name,'test');
    return {asset_class:[{name:'index',value:'42'}]};
  },async(action,p)=>{
    calls.push(action);
    assert.equal(p.class_value0,'42');
    return {asset:{market_fee:.1}};
  });
  assert.deepEqual(await Promise.all([fees(1,100,'test'),fees(1,100,'test')]),[1500,1500]);
  assert.equal(calls.length,3);
});

test('WT Live ZIP and local UserSkins directory bind only matching color maps',async()=>{
  const files={'skin.blk':strToU8('set_tex{from:t="Tank_Body_c*" to:t="red.tga"} replace_tex{from:t="Tank_Body_n*" to:t="blue.tga"}'),
    'red.tga':new Uint8Array(8),'blue.tga':new Uint8Array(8),'unrelated.txt':new Uint8Array(8)};
  for(const input of [[new File([zipSync(files).slice()],'example.zip')],Object.entries(files).map(([n,b])=>new File([b.slice()],n))]){
    const source=await userFiles(input);
    assert(!source.has('unrelated.txt'));
    assert.deepEqual([...(await bindingsForSkin(source,['tank_body','gun']))],[['tank_body','red.tga']]);
  }
  await assert.rejects(userFiles([new File([],'a.dds'),new File([],'A.DDS')]));
});
