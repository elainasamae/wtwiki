import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import * as T from 'three';
import { fleet } from '../src/paint/fleet';
import { bindingsForSkin, previewMaterial, userFiles } from '../src/paint/user-skins';

const blob = (text = '') => new Blob([text]);
const f111fParts = ['f_111f_c', 'f_111f_body2_c', 'f_111f_hatch_c'];

test('a partial aircraft ZIP distinguishes defaults from missing BLK targets', async () => {
  const archive = zipSync({
    WTWIKI_f_111f: {
      'F_111F.BLK': strToU8(`
        replace_tex { from:t="f_111f_c*" to:t="myWing.TGA" }
        replace_tex { from:t="f_111f_body2_c*" to:t="Missing.dds" }
      `),
      'mywing.tga': new Uint8Array(),
      'f_111f_dmg_c.tga': new Uint8Array(),
    },
  });
  const files = await userFiles([new File([archive.slice()], 'WTWIKI_f_111f.zip')]);
  const missing = new Map<string, string>();
  const rules = await bindingsForSkin(files, f111fParts, missing);
  assert.deepEqual([...rules], [['f_111f_c', 'mywing.tga']]);
  assert.deepEqual([...missing], [['f_111f_body2_c', 'missing.dds']]);
});

test('explicit replacements and exact part names take priority over inferred aliases', async () => {
  const files = new Map([
    ['body_d.tga', blob()],
    ['body_a.tga', blob()],
    ['wing_c.tga', blob()],
    ['wing_a.dds', blob()],
    ['skin.blk', blob('replace_tex { from:t="body_c*" to:t="new.tga" }')],
    ['new.tga', blob()],
  ]);
  const rules = await bindingsForSkin(files, ['body_c', 'body_d', 'wing_c']);
  assert.deepEqual(Object.fromEntries(rules), { body_c: 'new.tga', body_d: 'body_d.tga', wing_c: 'wing_c.tga' });
});

test('all catalog aircraft can rematch their own texture filenames, including shared slots', async () => {
  let multi = 0;
  for (const [id, { skins, bindings }] of Object.entries(fleet)) {
    if (!skins) continue;
    const parts = Object.keys(skins);
    if (parts.length > 1) multi++;
    const files = new Map(parts.map(p => [p.toLowerCase() + '.tga', blob()]));
    const rules = await bindingsForSkin(files, Object.values(bindings));
    for (const p of parts) assert.equal(rules.get(p), p.toLowerCase() + '.tga', id + ' ' + p);
  }
  assert(multi > 1000);
});

test('a shared import preserves each airframe surface and never inherits draft shaders', () => {
  const paint = new T.DataTexture();
  const base = new T.Texture();
  base.flipY = false;
  base.repeat.set(9, 9.00097656);
  base.offset.set(-8, -8);
  base.updateMatrix();
  const metal = new T.Texture();
  const mat = new T.MeshStandardMaterial({
    map: base, metalnessMap: metal, roughnessMap: metal, normalMap: new T.Texture(),
    metalness: 0.7, roughness: 0.4, transparent: true, opacity: 0.85, alphaTest: 0.1,
  });
  mat.onBeforeCompile = () => { throw Error('draft overlay'); };
  const other = mat.clone();
  other.map = new T.Texture();
  other.map.channel = 1;
  other.map.matrixAutoUpdate = false;
  other.map.matrix.setUvTransform(0.1, 0.2, 0.99, 0.91, 0.3, 0, 0);
  const first = previewMaterial(mat, paint, true, false, 8);
  const second = previewMaterial(other, paint, true, false, 8);
  const untouched = previewMaterial(mat, undefined, true, false, 8);
  assert.notEqual(first.map, second.map);
  assert.equal(first.map!.source, second.map!.source);
  assert.deepEqual(first.map!.repeat, base.repeat);
  assert.deepEqual(first.map!.offset, base.offset);
  assert.equal(second.map!.channel, 1);
  assert.equal(second.map!.matrixAutoUpdate, false);
  assert.deepEqual(second.map!.matrix, other.map.matrix);
  assert.equal(mat.map, base);
  assert.equal(untouched.map, base);
  for (const copy of [first, untouched]) {
    assert.notEqual(copy.onBeforeCompile, mat.onBeforeCompile);
    for (const key of ['normalMap', 'roughnessMap', 'metalnessMap', 'metalness', 'roughness', 'transparent', 'opacity', 'alphaTest'] as const)
      assert.equal(copy[key], mat[key], key);
  }
  let released = 0;
  for (const map of [base, paint, metal, first.map!, second.map!]) map.addEventListener('dispose', () => released++);
  for (const copy of [first, second, untouched]) copy.dispose();
  assert.equal(released, 2);
});

test('bindingsForSkin matches all 3 F-111F parts via direct filenames and ignores normal/damage maps', async () => {
  const files = new Map<string, Blob>([
    ['f_111f_c.tga', blob()],
    ['f_111f_n.tga', blob()],
    ['f_111f_c_dmg.tga', blob()],
    ['f_111f_body2_c.dds', blob()],
    ['f_111f_body2_n.dds', blob()],
    ['f_111f_hatch_c.dds', blob()],
  ]);
  const rules = await bindingsForSkin(files, f111fParts);
  assert.deepEqual(Object.fromEntries(rules), {
    f_111f_c: 'f_111f_c.tga',
    f_111f_body2_c: 'f_111f_body2_c.dds',
    f_111f_hatch_c: 'f_111f_hatch_c.dds',
  });
});

test('bindingsForSkin resolves .blk rules with extensionless targets, .tga->.dds mismatches, and block comments', async () => {
  const blk = `
    name:t="user"
    /* replace_tex { from:t="f_111f_c*" to:t="wrong.dds" } */
    replace_tex{
      from:t="f_111f_c*"
      to:t="custom_airframe.tga"
    }
    replace_tex{
      from:t="f_111f_body2_c*"
      to:t="custom_body2"
    }
    replace_tex{
      from:t="*f_111f_hatch_a*"
      to:t="skins/custom_hatch.dds"
    }
    replace_tex{
      from:t="f_111f_c_dmg*"
      to:t="custom_dmg.dds"
    }
  `;
  const files = new Map<string, Blob>([
    ['f_111f.blk', blob(blk)],
    ['custom_airframe.dds', blob()],
    ['custom_body2.dds', blob()],
    ['custom_hatch.dds', blob()],
    ['custom_dmg.dds', blob()],
    ['wrong.dds', blob()],
  ]);
  const rules = await bindingsForSkin(files, f111fParts);
  assert.deepEqual(Object.fromEntries(rules), {
    f_111f_c: 'custom_airframe.dds',
    f_111f_body2_c: 'custom_body2.dds',
    f_111f_hatch_c: 'custom_hatch.dds',
  });
});
