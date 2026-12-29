import assert from 'node:assert/strict';
import test from 'node:test';
import { englishName, found, searchKeys, searchQuery } from '../src/market/search';
import { vehicleDisplayNames } from '../src/shared/vehicle-display-names';
import { marketVehicleName } from '../src/market/vehicle-names';

const finds = (names: string[], hash: string, query: string) => searchKeys(names, hash).some((key) => found(key, searchQuery(query)));

test('names are searched one by one: the end of one never runs into the next', () => {
  // The battleship's names and the game's id once ran together into "…oklahomaus_battleship…".
  const oklahoma = ['俄克拉荷马（美国）', '俄克拉荷马', 'Oklahoma'];
  assert.equal(finds(oklahoma, 'id50359_uss_oklahoma_usa', 'maus'), false);
  assert.equal(finds(oklahoma, 'id50359_uss_oklahoma_usa', 'oklahoma'), true);
  assert.equal(finds(oklahoma, 'id50359_uss_oklahoma_usa', '俄克拉荷马'), true);
  assert.equal(finds(["Maus 'X-1'"], 'ugcitem_1001812', 'maus'), true);
  assert.equal(finds(["F-4F Experimental Schema 'Wolkenmaus'"], 'ugcitem_1001252', 'maus'), true);
});

test('spaces may be left out, but only from the start of a word', () => {
  assert.equal(finds(['米格-15bis: 红 23 涂装'], 'MiG-15bis: Red 23', '红23'), true);
  assert.equal(finds(['米格-15bis: 红 23 涂装'], 'MiG-15bis: Red 23', '红 23 涂装'), true);
  assert.equal(finds(['米格-15bis: 红 23 涂装'], 'MiG-15bis: Red 23', 'red23'), true);
  assert.equal(finds(['Leopard 2A6'], '', 'leopard2a6'), true);
  assert.equal(finds(['Leopard 2A6'], '', 'd2a6'), false);
  assert.equal(finds(['Puma USA'], '', 'maus'), false);
  assert.equal(finds(['Puma USA'], '', 'pumausa'), true);
});

test('the market key counts as a name only where it is one', () => {
  assert.equal(englishName('ugcitem_1002277'), '');
  assert.equal(englishName('id20347_crocodile_jaws'), 'crocodile jaws');
  assert.equal(englishName('items_M60 AMBT (USA)'), 'M60 AMBT (USA)');
  assert.equal(englishName('MiG-15bis: Red 23'), 'MiG-15bis: Red 23');
  assert.equal(finds(['鳄吻'], 'id20347_crocodile_jaws', 'crocodile jaws'), true);
  assert.equal(finds(["Maus 'Kummersdorf proving'"], 'ugcitem_1002277', 'ugcitem'), false);
});

test('market vehicles are found by their names, not by the unit id', () => {
  const index = { groups: {}, vehicles: { us_battleship_oklahoma: '俄克拉荷马' }, english: { us_battleship_oklahoma: 'Oklahoma' } };
  const names = vehicleDisplayNames(index, true);
  assert.deepEqual(names.nameList('US_BATTLESHIP_OKLAHOMA'), ['俄克拉荷马', 'Oklahoma']);
  const listing = { type: 'ship', name: '俄克拉荷马（美国）', icon: 'https://static-ggc.gaijin.net/units/us_battleship_oklahoma.png' };
  const vehicle = marketVehicleName(listing, names)!;
  assert.deepEqual(vehicle.searchNames, ['俄克拉荷马（美国）', '俄克拉荷马', 'Oklahoma']);
  assert.equal(finds([vehicle.name, ...vehicle.searchNames], 'id50359_uss_oklahoma_usa', 'battleship'), false);
});
