import assert from 'node:assert/strict';
import test from 'node:test';
import { labels } from '../src/tree/detailNames';
import { formatLoadoutParameter as format } from '../src/tree/loadoutParameterDisplay';

test('gun pod ammunition uses Chinese labels and keeps the original count', () => {
  assert.equal(labels.Ammunition, '弹药数量');
  assert.equal(format('Ammunition', '2,000 rounds'), '2,000 发');
  assert.equal(format('Ammunition', '1 round'), '1 发');
  assert.equal(format('弹药数量', '20 毫米 GAU-4 机炮: 1200 发'), '20 毫米 GAU-4 机炮: 1200 发');
  assert.equal(format('Ammunition', '250 rounds', false), '250 rounds');
});

test('guidance combinations retain their abbreviations and do not change unrelated identifiers', () => {
  assert.equal(format('Guidance', 'ARH + IOG + DL'), '主动雷达（ARH） + 惯性导航（IOG） + 数据链（DL）');
  assert.equal(format('Guidance', 'TV+GNSS+MITL'), '电视 + 卫星导航（GNSS） + 人在回路（MITL）');
  assert.equal(format('Guidance', 'SARH'), '半主动雷达制导（SARH）');
  assert.equal(format('Guidance', 'ARH + IOG', false), 'ARH + IOG');
  assert.equal(format('Band', 'I（8–10 GHz）'), 'I（8–10 GHz）');
  assert.equal(format('Explosive Type', 'HMX'), '奥克托今');
  assert.equal(format('Explosive Type', 'PBXN-102'), 'PBXN-102');
});
