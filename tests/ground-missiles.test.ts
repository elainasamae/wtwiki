import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { simulate, GROUND_DEFAULTS, guidance, type Dataset } from '../src/missiles/physics';
const ground: Dataset = JSON.parse(fs.readFileSync('Data/air-to-ground-ballistics.json', 'utf8'));
test('air-to-ground seekers distinguish TV, infrared, laser and manual control', () => {
  const get = (id: string) => ground.missiles.find((m) => m.id === id)!;
  assert.equal(guidance(get('us_agm_65a')), '电视');
  assert.equal(guidance(get('us_agm_65d')), '红外');
  assert.equal(guidance(get('us_hellfire_agm_114_k')), '激光');
  assert.equal(guidance(get('us_agm_12b_bullpup')), '指令');
  assert.equal(get('su_kh_31a').propulsionApproximation, 'nominal-full-flow');
  assert.ok(get('su_kh_31a').rocket.motorStages!.some((stage) => stage.force > 0));
});
test('ground missile snapshot preserves category, source, stationary ground targets and finite trajectories', () => {
  assert.equal(ground.missiles.length, new Set(ground.missiles.map((m) => m.id)).size);
  for (const m of ground.missiles) {
    assert.equal(m.category, 'air-to-ground');
    assert.ok(m.source.includes(ground.commit));
    const f = simulate(m, GROUND_DEFAULTS);
    assert.ok(f.samples.length > 1, m.id);
    assert.ok(
      f.samples.every((s) => Object.values(s).every(Number.isFinite)),
      m.id,
    );
    assert.ok(
      f.samples.every((s) => s.ty === 0 && s.tx === GROUND_DEFAULTS.distance && s.tz === 0),
      m.id,
    );
  }
  assert.ok(!ground.missiles.some((m) => m.id === 'su_9m342'));
});
test('AASM variants take their seeker from guidanceType', () => {
  const get = (id: string) => ground.missiles.find((m) => m.id === id)!;
  // The 500 kg IR variant also carries the laser variant's laserSeeker block.
  assert.equal(guidance(get('fr_500kg_aasm_500_hammer_ir')), '红外');
  assert.equal(guidance(get('fr_250kg_aasm_250_hammer_ir')), '红外');
  assert.equal(guidance(get('fr_500kg_aasm_500_hammer_laser')), '激光');
  assert.equal(guidance(get('fr_250kg_aasm_250_hammer_laser')), '激光');
});
test('Mavericks hit a standing target from a level launch, and no flight goes below the ground', () => {
  const get = (id: string) => ground.missiles.find((m) => m.id === id)!;
  const close = { ...GROUND_DEFAULTS, launchAltitude: 2000, distance: 5000 };
  for (const id of ['us_agm_65a', 'us_agm_65b', 'us_agm_65d', 'us_agm_65e', 'us_agm_65k', 'su_kh_29t'])
    for (const c of [GROUND_DEFAULTS, close]) assert.equal(simulate(get(id), c).outcome, 'hit', `${id} ${c.distance} m`);
  for (const m of ground.missiles) {
    const f = simulate(m, close);
    assert.ok(f.samples.every((s) => s.y >= 0), m.id);
    // A flight that ends on the ground ends where it reached it.
    if (f.reason.includes('触地')) assert.equal(f.samples.at(-1)!.y, 0, m.id);
  }
});
