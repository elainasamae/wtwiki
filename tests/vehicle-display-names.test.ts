import assert from 'node:assert/strict';
import test from 'node:test';
import { vehicleDisplayNames } from '../src/shared/vehicle-display-names';
import { marketItemSearchNames, marketVehicleName } from '../src/market/vehicle-names';
import { searchMatcher } from '../src/shared/search-key';

test('historical names resolve by unit ID with the insignia of each tree language', () => {
  const index = {
    vehicles: { sabre: '▅军刀', a: '同名', b: '同名' },
    english: { sabre: 'F-86 ▅', a: 'A', b: 'B', preview: 'Prototype' },
    groups: {},
  };
  const zh = vehicleDisplayNames(index, true), en = vehicleDisplayNames(index, false);
  assert.equal(zh.label('SABRE', '军刀'), '▅军刀');
  assert.equal(en.label('sabre', '军刀'), 'F-86 ▅');
  assert.equal(zh.label('preview', 'old'), 'Prototype');
  assert.equal(zh.label('constructor', '未收录'), '未收录');
  assert.equal(en.label(undefined, '目标载具未确认'), '目标载具未确认');
  assert.equal(vehicleDisplayNames(null, true).label('sabre', '历史名称'), '历史名称');
  assert.match(en.searchNames('sabre', '旧名称'), /旧名称.*军刀.*F-86.*sabre/);
  assert.equal(zh.replayFilter('▅军刀'), 'sabre');
  assert.equal(en.replayFilter('F-86 ▅'), 'sabre');
  assert.equal(zh.replayFilter('同名'), '同名');
  assert.equal(en.replayFilter('F-8'), 'F-8');
});

test('market vehicle coupons use the unit icon ID and keep the listing country', () => {
  const names = vehicleDisplayNames({ groups: {}, vehicles: { jp_tiger: '▅六号重战车' } }, true);
  const listing = { type: 'tank', name: '旧名（日本）', icon: 'https://static-ggc.gaijin.net/units/JP_TIGER_improved.png' };
  assert.equal(marketVehicleName(listing, names)?.name, '▅六号重战车（日本）');
  assert.equal(marketVehicleName({ ...listing, type: 'skin' }, names), null);
  assert.equal(marketVehicleName({ ...listing, icon: null }, names), null);
});

test('the Chinese vehicle names find market skins that only have an English name', () => {
  const names = vehicleDisplayNames({
    groups: {},
    vehicles: { germ_leopard_2a6: '豹 2A6', sw_leopard_2a6nl: '▄豹 2A6', germ_leopard_2k: '豹 2K', germ_pzkpfw_vi_ausf_e_tiger: '虎式坦克 E 型', germ_pzkpfw_vi_ausf_h1_tiger_animal_version: '␠虎', germ_pzkpfw_vi_ausf_b_tiger_iih: '虎王' },
    english: { germ_leopard_2a6: 'Leopard 2A6', sw_leopard_2a6nl: '▄Leopard 2A6', germ_leopard_2k: 'Leopard 2K', germ_pzkpfw_vi_ausf_e_tiger: 'Tiger E', germ_pzkpfw_vi_ausf_h1_tiger_animal_version: '␠Tiger', germ_pzkpfw_vi_ausf_b_tiger_iih: 'Tiger II' },
  }, true);
  const skin = (name: string, type = 'skin') => ({ name, type, icon: null });
  const found = (query: string, item: ReturnType<typeof skin>) => searchMatcher(query)(item.name, marketItemSearchNames(item, names));
  const leopard = skin("Leopard 2A6 '100' National Training Center"), tiger = skin("Tiger E, '312', s.Pz.Abt. 505");
  for (const query of ['豹2A6', '豹 2A6', '豹2a6', '豹', 'leopard 2a6']) assert.ok(found(query, leopard), query);
  for (const query of ['虎式', '虎式坦克', '虎']) assert.ok(found(query, tiger), query);
  assert.ok(!found('豹2A6', skin("Leopard 2K Flecktarn")));
  assert.ok(!found('虎式', skin("Tiger II 'Kriegsgott'")));
  assert.ok(!found('豹2A6', skin('Leopard 2A6', 'chest')));
  assert.equal(marketItemSearchNames(skin('Unknown vehicle'), names), undefined);
  // The coupon of the vehicle that the game names 虎 alone.
  const coupon = { name: '虎（德国）', type: 'tank', icon: 'https://static-ggc.gaijin.net/units/germ_pzkpfw_vi_ausf_h1_tiger_animal_version_improved.png' };
  assert.ok(searchMatcher('虎式')(marketVehicleName(coupon, names)?.searchNames));
});

test('replay lookups index each catalogue once and keep bilingual name collisions ambiguous', () => {
  let reads = 0;
  const index = {
    get vehicles() { reads++; return { first: '同名', other: '其他', last: '同名' }; },
    english: { first: 'First', other: '其他', last: '同名' },
    groups: {},
  };
  const names = vehicleDisplayNames(index, true);
  for (let i = 0; i < 100; i++) {
    assert.equal(names.replayFilter('同名'), '同名');
    assert.equal(names.replayFilter('其他'), 'other');
    assert.equal(names.replayFilter('First'), 'first');
  }
  assert.equal(reads, 1);
});
