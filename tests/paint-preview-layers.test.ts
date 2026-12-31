import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import {
  bindingsForSkin,
  patternTransform,
  previewMaterial,
  skinInfo,
} from '../src/paint/user-skins';

function pack(id: string, config: string, ...textures: string[]) {
  return new Map([
    [id + '.blk', new Blob([config])] as const,
    ...textures.map((name) => [name, new Blob()] as const),
  ]);
}

test('Leclerc base camouflage and per-part set_tex overlay remain separate', async () => {
  const info = skinInfo('fr_leclerc_s1');
  const files = pack(
    info.vehicle,
    [
      'scale:r=2.0',
      'rotation:r=-100',
      'replace_tex {from:t="fr_camo_vert_olive_arme*" to:t="green.tga"}',
      'set_tex {from:t="leclerc_s1_body_c*" to:t="paint.dds" param:t="camo_skin_tex"}',
      'replace_tex {from:t="leclerc_s1_gun_c*" to:t="gun.dds"}',
    ].join('\n'),
    'green.tga',
    'paint.dds',
    'gun.dds',
  );
  const rules = await bindingsForSkin(
    files,
    ['fr_camo_vert_olive_arme', 'leclerc_s1_body', 'leclerc_s1_gun'],
    new Map(),
    info,
  );
  assert.equal(rules.get('fr_camo_vert_olive_arme'), 'green.tga');
  assert.equal(rules.get('leclerc_s1_body'), 'paint.dds');
  assert.deepEqual([...info.overlays], ['leclerc_s1_body']);
  assert.equal(info.scale, 2);
  assert.equal(info.rotation, -100);
  const mid = new T.Vector2(0.5, 0.5);
  const matrix = patternTransform(info.scale, info.rotation);
  assert(mid.clone().applyMatrix3(matrix).distanceTo(mid) < 1e-6);
  assert(Math.abs(new T.Vector2(1, 0.5).applyMatrix3(matrix).distanceTo(mid) - 0.25) < 1e-6);
  assert.deepEqual(
    patternTransform(1, 0).elements.map((x) => x + 0),
    new T.Matrix3().elements,
  );
});

test('machine-gun slots are colors; damage and packed textures are not', async () => {
  const info = skinInfo('cn_ztz_99a');
  const files = pack(
    info.vehicle,
    'set_tex {from:t="ztz_99a_mg_c*" to:t="ztz_99a_mg.dds" param:t="camo_skin_tex"}',
    'ztz_99a_mg.dds',
    'ztz_99a_mg_n.dds',
    'ztz_99a_mg_dmg_c.dds',
  );
  const rules = await bindingsForSkin(files, ['ztz_99a_mg'], new Map(), info);
  assert.deepEqual([...rules], [['ztz_99a_mg', 'ztz_99a_mg.dds']]);
  assert.equal(info.normals.get('ztz_99a_mg'), 'ztz_99a_mg_n.dds');
  assert(info.overlays.has('ztz_99a_mg'));
});

test('a Rafale color slot accepts the exact n_ao filename from its config, not an inferred match', async () => {
  const info = skinInfo('rafale_c_f3'),
    missing = new Map<string, string>();
  const target = 'pylon_rafale_central_n_ao.dds',
    slot = 'pylon_rafale_central_c';
  const files = pack(
    info.vehicle,
    'replace_tex {from:t="pylon_rafale_central_c*" to:t="pylon_rafale_central_n_ao.dds"}',
    target,
  );
  await bindingsForSkin(files, [], missing, info);
  assert.equal(info.extra.get(slot), target);
  assert.equal(missing.size, 0);
  assert.equal((await bindingsForSkin(files, [slot])).get(slot), target);
  files.delete(info.vehicle + '.blk');
  assert.equal((await bindingsForSkin(files, [slot])).size, 0);
});

test('conflicting duplicate pylon assignment keeps valid color and reports a separate missing texture', async () => {
  const info = skinInfo('f_14b'),
    missing = new Map<string, string>();
  const files = pack(
    info.vehicle,
    [
      'replace_tex{ from:t="one_n*" to:t="n.tga" }',
      'replace_tex{ from:t="three_c*" to:t="three.dds" }',
      'replace_tex{ from:t="three_c*" to:t="n.tga" }',
      'replace_tex{ from:t="aero_7_olive_c*" to:t="missing.tga" }',
    ].join('\n'),
    'n.tga',
    'three.dds',
  );
  await bindingsForSkin(files, [], missing, info);
  assert.equal(info.extra.get('three_c'), 'three.dds');
  assert.equal(info.conflicts.size, 1);
  assert.deepEqual([...missing.values()], ['missing.tga']);
});

test('ground preview composes the original paint mask, UV0 overlay and packed surface without editor effects', () => {
  const original = new T.MeshStandardMaterial({ map: new T.Texture() });
  original.onBeforeCompile = () => {
    throw new Error('draft shader leaked');
  };
  const tile = new T.Texture(),
    overlay = new T.Texture(),
    packed = new T.DataTexture();
  const preview = previewMaterial(original, undefined, false, false, 4, packed, {
    transform: patternTransform(1, 0),
    tile,
    overlay,
    finish: {
      key: 'cloth',
      compile(shader) {
        shader.uniforms.exteriorTile = { value: null };
        shader.fragmentShader =
          'texture2D(exteriorTile, vExteriorCloth * 2.0 - 0.5);\n' + shader.fragmentShader;
      },
    },
  });
  const shader = {
    uniforms: {},
    fragmentShader: T.ShaderLib.standard.fragmentShader,
  } as Parameters<typeof preview.onBeforeCompile>[0];
  preview.onBeforeCompile(shader, {} as T.WebGLRenderer);
  assert.equal(shader.uniforms.exteriorTile.value, tile);
  assert.equal(shader.uniforms.skinOverlay.value, overlay);
  for (const term of [
    'skinTransform * vec3(vExteriorCloth',
    'texture2D(skinOverlay, vMapUv)',
    'detail.a',
    'wtSurface.a',
  ])
    assert(shader.fragmentShader.includes(term), term);
  assert.equal(original.normalMap, null);
});
