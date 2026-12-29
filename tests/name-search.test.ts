import assert from 'node:assert/strict';
import test from 'node:test';
import { namesMatch } from '../src/shared/name-search';
import { vehicleDisplayNames } from '../src/shared/vehicle-display-names';

// As the player page and the replay statistics filter their vehicle rows.
const index = {
  groups: {},
  vehicles: { us_battleship_oklahoma: '俄克拉荷马', germ_pzkpfw_vi_ausf_e_tiger: '虎', germ_pzkpfw_maus: '鼠', germ_pzkpfw_vi_ausf_p_tiger: 'VK 45.01 (P)', us_f_16a: 'F-16A', us_f_4c: 'F-4C', ussr_is_2_1944: 'IS-2 1944 年型' },
  english: { us_battleship_oklahoma: 'Oklahoma', germ_pzkpfw_vi_ausf_e_tiger: 'Tiger H1', germ_pzkpfw_maus: 'Maus', germ_pzkpfw_vi_ausf_p_tiger: 'VK 45.01 (P)', us_f_16a: 'F-16A', us_f_4c: "F-4C Phantom II 'VF-161'", ussr_is_2_1944: 'IS-2 mod.1944' },
};
const names = vehicleDisplayNames(index, true);
const shown = (typed: string) => Object.keys(index.english).filter((id) => {
  const label = names.label(id, id);
  return namesMatch([label, id === 'us_f_4c' ? "F-4C Phantom II 'VF-161'" : label, ...names.nameList(id)], typed);
});

test('vehicle rows are found by their names, each on its own, not by the unit id', () => {
  assert.deepEqual(shown('maus'), ['germ_pzkpfw_maus']);
  assert.deepEqual(shown('鼠'), ['germ_pzkpfw_maus']);
  // The Porsche Tiger is called VK 45.01 (P); only its unit id says tiger.
  assert.deepEqual(shown('tiger'), ['germ_pzkpfw_vi_ausf_e_tiger']);
  assert.deepEqual(shown('虎'), ['germ_pzkpfw_vi_ausf_e_tiger']);
  assert.deepEqual(shown('battleship'), []);
  assert.deepEqual(shown('oklahoma'), ['us_battleship_oklahoma']);
});

test('punctuation and spaces may be left out, but a word is not glued to the next', () => {
  assert.deepEqual(shown('F-16'), ['us_f_16a']);
  assert.deepEqual(shown('f16'), ['us_f_16a']);
  assert.deepEqual(shown('Ｆ－１６'), ['us_f_16a']);
  assert.deepEqual(shown('vf161'), ['us_f_4c']);
  assert.deepEqual(shown('is2'), ['ussr_is_2_1944']);
  assert.deepEqual(shown('is-2 1944'), ['ussr_is_2_1944']);
  assert.deepEqual(shown('vk4501'), ['germ_pzkpfw_vi_ausf_p_tiger']);
  assert.equal(namesMatch(['豹 2A6'], '豹2'), true);
  assert.equal(namesMatch(['Puma USA'], 'maus'), false);
  assert.equal(shown('').length, Object.keys(index.english).length);
  assert.equal(shown(' - ').length, Object.keys(index.english).length);
});
