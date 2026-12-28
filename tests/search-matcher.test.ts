import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preparedMatcher, prepareSearchName, searchMatcher, treeMatcher } from '../src/shared/search-key';

test('tree searches use unit IDs for meaningful queries and names for literal punctuation', () => {
  const matches = (query: string) => treeMatcher(query)('T-90M', undefined, 'ussr_t_90m_2020');
  for (const query of ['_', ' ＿ ', '__']) assert.equal(matches(query), false);
  for (const query of ['-', ' ', 'ussr_t_90m', 't90m']) assert.equal(matches(query), true);
});

test('market fragments can still cross spaces inside an item name', () => {
  assert.ok(searchMatcher('opard2A6', { ignoreSpaces: true })("Leopard 2A6 '100'"));
  assert.ok(searchMatcher('6a涂装', { ignoreSpaces: true })('F-16A 涂装'));
  assert.equal(searchMatcher('m1', { ignoreSpaces: true })('BM-13'), false);
});

test('a vehicle is found however its name is joined', () => {
  for (const [typed, ...names] of [
    ['豹2A6', '豹 2A6', 'Leopard 2A6'],
    ['leopard2a6', '豹 2A6', 'Leopard 2A6'],
    ['LEOPARD-2a6', '豹 2A6', 'Leopard 2A6'],
    ['t90', 'T-90A'],
    ['Ｔ９０', 'T-90A'],
    ['т-90', 'T-90A'],
    ['T-80U-E1', 'T-80U-Е1'],
    ['sdkfz251', 'Sd.Kfz. 251/9'],
    ['109e', 'Bf 109 E-3'],
    ['f16c', 'ussr_x', 'f_16c_block_50'],
    ['米格29', '◊米格-29 (9-12A)'],
    ['90a', 'T-90A'],
    ['-', 'T-90A'],
    [' ', 'anything'],
  ])
    assert.equal(searchMatcher(typed)(...names), true, typed);
});

test('a short search does not start inside a word', () => {
  for (const [typed, ...names] of [
    ['m1', 'BM-13', 'ussr_bm_13'],
    ['v1', 'Strv 103'],
    ['t3', 'Fiat 3000'],
    ['*', 'T-90A'],
  ])
    assert.equal(searchMatcher(typed)(...names), false, typed);
  assert.equal(searchMatcher('m1')('M1A2'), true);
});

test('prepared market searches keep literal punctuation, mixed scripts and separate fields', () => {
  for (const row of [
    ['豹 2A6', "Leopard 2A6 '100'", 'germ_leopard_2a6'],
    ['F-16A 涂装', undefined, 'f_16a'],
    ['T-80U-Е1', 'BM-13', 'ussr_bm_13'],
    ['波兰 • 镜湖', '№ １', '型 号'],
  ]) {
    const prepared = row.map(prepareSearchName);
    for (const query of [' ', '_', '‐', '豹２ａ６', 'opard2a6', '6a涂装', 'т80u-e1', 'm1', '波兰镜湖', '型号', '1bm']) {
      assert.equal(preparedMatcher(query)(...prepared), searchMatcher(query, { ignoreSpaces: true })(...row), query);
    }
  }
});
