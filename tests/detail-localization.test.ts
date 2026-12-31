import assert from 'node:assert/strict';
import test from 'node:test';
import { aircraftGunName, ammoType, engineName, modificationLabel, radarModeText, roundName, sensorTitle } from '../src/tree/detailLocalization';
import { characteristicValue } from '../src/tree/displayNames';

test('localizes sensor modes without rewriting radar models', () => {
  assert.equal(radarModeText('ground_search'), '对地搜索');
  assert.equal(radarModeText('pulseShortStc'), '短脉冲（STC）');
  assert.equal(radarModeText('PD HDN VS'), 'PD HDN VS');
  assert.equal(sensorTitle('Phalanx Track Radar'), '密集阵跟踪雷达');
  assert.equal(sensorTitle('AN/APG-81'), 'AN/APG-81');
});

test('aircraft turrets, engine series and naval weapon details use localized units', () => {
  assert.equal(aircraftGunName('Turret — 7.92 mm MG 15 machine gun'), '炮塔 — 7.92 毫米 MG 15 机枪');
  assert.equal(engineName('2 × RD-33 series 3'), '2 × RD-33 第 3 系列');
  assert.equal(characteristicValue('Ammunition', '2,000 rounds', 'zh'), '2,000 发');
  assert.equal(characteristicValue('Guidance', 'Semi-Automatic (SACLOS)', 'zh'), '半自动视线指令制导');
  assert.equal(characteristicValue('Ammunition', '2,000 rounds', 'en'), '2,000 rounds');
});

test('naval belt codes keep model suffixes and familiar abbreviations', () => {
  assert.equal(roundName('ap_ball'), '穿甲弹');
  assert.equal(roundName('ap_i_t_ball_M20'), 'M20 穿甲燃烧曳光弹');
  assert.equal(roundName('M829A3'), 'M829A3');
  assert.equal(ammoType('AP/T/IT/Ball'), 'AP/T/IT/普通弹');
  assert.equal(ammoType('SP Common'), '特种常规弹');
  assert.equal(ammoType('Smoke'), '烟雾弹');
});

test('modification labels use exact belt data and avoid guessing a shell type', () => {
  const mod = { ammunition: [{ belts: [{ name: '被帽风帽穿甲' }] }] };
  assert.equal(modificationLabel('M61 shot', mod), 'M61 被帽风帽穿甲弹');
  assert.equal(modificationLabel('M61 shot', {}), 'M61 炮弹');
  assert.equal(modificationLabel('Omni-purpose 7.92 mm ammunition belt', {}), '7.92 毫米通用弹链');
  assert.equal(modificationLabel('HVAR', {}), 'HVAR 火箭弹');
  assert.equal(modificationLabel('M61 被帽风帽穿甲弹', mod), 'M61 被帽风帽穿甲弹');
});