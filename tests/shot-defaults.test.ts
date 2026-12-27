import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DEFAULT_ATTACKER, DEFAULT_TARGET, modern, resolveVehicle } from '../config/shot-defaults';

test('the example pair is still eligible and its target has a preloadable exterior', () => {
  const data = (name: string) => JSON.parse(readFileSync('Data/shot/' + name + '.json', 'utf8'));
  const models = data('exterior/index');
  assert.ok(models[DEFAULT_TARGET]);
  assert.equal(resolveVehicle(data('targets').targets.filter(modern), '', DEFAULT_TARGET, models).substituted, false);
  assert.equal(resolveVehicle(data('attackers').attackers.filter(modern), '', DEFAULT_ATTACKER).substituted, false);
});

test('missing or demoted defaults use a stable fallback without overriding explicit selections', () => {
  const items = [{ id: 'z', rank: 8 }, { id: 'old', rank: 6 }, { id: 'a', rank: 7 }].filter(modern);
  const models = { z: 'z.glb' };
  for (const list of [items, [...items].reverse()]) {
    assert.deepEqual(resolveVehicle(list, '', 'old', models), { id: 'z', substituted: true });
    assert.deepEqual(resolveVehicle(list, 'a', 'old', models), { id: 'a', substituted: false });
    assert.deepEqual(resolveVehicle(list, 'missing', 'a'), { id: 'a', substituted: true });
    assert.deepEqual(resolveVehicle(list, '', 'old'), { id: 'a', substituted: true });
  }
  assert.throws(() => resolveVehicle([], '', 'old'));
});
