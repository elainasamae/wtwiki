import test from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import * as T from 'three';
import { configText, userFiles } from '../src/paint/skin-archive';
import { bindingsForSkin, previewMaterial, skinInfo } from '../src/paint/user-skins';
import { previewSlots, tankSlot, optionalStore } from '../src/paint/preview-mounts';
import { fleet } from '../src/paint/fleet';

function pack(entries: Record<string, string>) {
  const bytes = zipSync(
    Object.fromEntries(Object.entries(entries).map(([path, s]) => [path, strToU8(s)])),
  );
  return new File([bytes.slice()], 'bundle.zip');
}

test('vehicle config selects local color, not another variant or an unrelated subfolder', async () => {
  const archive = pack({
    'set1/us_m1a2_abrams.blk': '',
    'set1/camo.tga': 'red',
    'set1/bag_a_c.dds': 'other',
    'set2/JP_TYPE_10.blk': '',
    'set2/Camo.tga': 'green',
    'shared.dds': 'common',
  });
  const selected = await userFiles([archive], 'jp_type_10');
  assert.equal(await configText(selected.get('camo.tga')!), 'green');
  assert(!selected.has('bag_a_c.dds'));
  assert(selected.has('shared.dds'));
});

test('duplicates with equal decompressed bytes are safe, different colors and conflicting configs are not', async () => {
  const text = 'x'.repeat(70000);
  const source = await userFiles([pack({ 'a/camo.tga': text, 'b/camo.tga': text })]);
  assert.equal(source.size, 1);
  await assert.rejects(userFiles([pack({ 'a/camo.tga': text + 'a', 'b/camo.tga': text + 'b' })]));
  await assert.rejects(userFiles([pack({ 'a/a.blk': '1', 'b/a.blk': '2' })], 'a'));
});

test('M1A2 accessories and shared custom normals are preview-only, with explicit color aliases', async () => {
  const vehicle = fleet.us_m1a2_abrams;
  const slots = previewSlots(vehicle.file);
  const mg = slots.matR15_dynamic_masked_chrome_bump;
  assert.equal(mg, 'mg_m240_c');
  assert(!vehicle.bindings.matR15_dynamic_masked_chrome_bump);
  assert(Object.values(slots).includes('bag_roll_b_c'));
  assert.deepEqual(previewSlots('wrong-000000000000.glb'), {});
  const source = await userFiles(
    [
      pack({
        'us_m1a2_abrams.blk':
          'replace_tex{from:t="mg_m240_c*" to:t="mg.dds"} replace_tex{from:t="mg_m240_n*" to:t="n_file.dds"}',
        'n_file.dds': 'sample',
        'mg.dds': 'sample',
      }),
    ],
    'us_m1a2_abrams',
  );
  const info = skinInfo('us_m1a2_abrams');
  const rules = await bindingsForSkin(source, [mg], new Map(), info);
  assert.equal(rules.get(mg), 'mg.dds');
  assert.equal(info.normals.get('mg_m240'), 'n_file.dds');
});

test('ground camouflage may use UV1 while a packed normal keeps the original UV and transform', () => {
  const base = new T.Texture(),
    surface = new T.DataTexture();
  base.repeat.set(2, 3);
  const mat = new T.MeshStandardMaterial({ normalMap: base });
  const preview = previewMaterial(mat, new T.DataTexture(), false, true, 4, surface);
  assert.equal(preview.map!.channel, 1);
  assert.equal(preview.normalMap!.channel, 0);
  assert.equal(preview.normalMap!.source, surface.source);
  assert.equal(preview.normalMap!.colorSpace, T.NoColorSpace);
  assert.deepEqual(preview.normalMap!.repeat, base.repeat);
  assert.equal(mat.normalMap, base);
});

test('F-16 belly tank alias requires its indexed pylon and exact tank size', () => {
  const slot = 'us_300gal_drop_tank_with_f_16_fuse_pylon_c';
  const available = new Set(Object.values(previewSlots(fleet.f_16c_block_50.file)));
  const choice = { parts: [1], nodes: ['pylon_ptb'] },
    requested = new Set([slot]);
  const file = 'us_300gal_drop_tank-fc3e81a9ad80.glb';
  assert.equal(tankSlot(file, requested, choice, available), slot);
  assert.equal(tankSlot(file, requested, choice, new Set()), undefined);
  assert.equal(tankSlot(file, requested, { ...choice, nodes: [] }, available), undefined);
  assert.equal(tankSlot(file.replace('300', '370'), requested, choice, available), undefined);
  assert(optionalStore('us_aim_120a_missile_c'));
  assert(optionalStore('us_500lb_mk_82_ldgp_c'));
  assert(!optionalStore('f_16c_block_50_c'));
});
