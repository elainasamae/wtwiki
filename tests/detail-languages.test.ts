import assert from 'node:assert/strict';
import test from 'node:test';
import { makeDetailLanguage } from '../src/tree/detailLanguages';
import { siteLanguageCodes } from '../src/shared/site-locales';
import { matchesLoadout } from '../src/tree/loadoutNames';

test('every site language has sensor, radar and modification labels without exposing source identifiers', () => {
  for (const lang of siteLanguageCodes) {
    const words = makeDetailLanguage(lang, s => s);
    for (const code of ['ground_search', 'surfaceMtiSearch', 'pulseLong', 'pulseShortStc', 'surfaceSearch']) {
      const label = words.radar(code);
      assert.ok(label && label !== code, lang + ' ' + code);
    }
    assert.equal(words.radar('TWS GTM'), 'TWS GTM');
    assert.equal(words.sensor('AN/APG-81'), 'AN/APG-81');
    assert.equal(words.round('M829A3'), 'M829A3');
    if (lang !== 'zh') assert.doesNotMatch(words.modification('Omni-purpose 7.92 mm ammunition belt', {}), /ammunition belt/);
  }
});

test('localized belt names cannot change a projectile model number', () => {
  const de = makeDetailLanguage('de', s => ({
    'M1 曳光弹': 'M8 Patrone, Leuchtspurmunition',
    '曳光弹': 'Leuchtspurmunition',
    'M20 穿甲燃烧曳光弹': 'M20 Patrone, Panzerbrechende Brandmunition mit Leuchtspur',
  } as Record<string,string>)[s] ?? s);
  assert.equal(de.round('t_ball_M1'), 'M1 Leuchtspurmunition');
  assert.equal(de.round('ap_i_t_ball_M20'), 'M20 Patrone, Panzerbrechende Brandmunition mit Leuchtspur');
});

test('Traditional Chinese also covers dynamically composed labels', () => {
  const tw = makeDetailLanguage('zh-TW', s => s);
  assert.equal(tw.chineseStore('2 × LD-8 anti-radiation missiles'), '2 × 雷電-8 反輻射導彈');
  assert.equal(tw.turret('Turret — 7.92 mm MG 15 machine gun'), '炮塔 — 7.92 毫米 MG 15 機槍');
  assert.equal(tw.radar('ground_search'), '對地搜索');
  assert.equal(tw.protection('arena', 'Arena（竞技场）'), 'Arena（競技場）');
});

test('localized guidance and ammunition keep their identifiers and search works with the visible name', () => {
  const ru = makeDetailLanguage('ru', s => s.replace('红外', 'ИК').replace('惯性导航', 'Инерциальная навигация').replace(' 发', ' выстр.'));
  assert.equal(ru.parameter('Guidance', 'IR + IOG'), 'ИК + Инерциальная навигация (IOG)');
  assert.equal(ru.parameter('Ammunition', '250 rounds'), '250 выстр.');
  const missile = { name: 'LD-8 anti-radiation missiles' };
  for (const query of ['ПРР', 'ld8', '雷电']) assert.ok(matchesLoadout(missile, query, 'ПРР LD-8'));
});