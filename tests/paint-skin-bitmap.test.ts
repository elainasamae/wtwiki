import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { zipSync, strToU8 } from 'fflate';
import { readBitmap } from '../src/paint/skin-bitmap';
import { userFiles } from '../src/paint/skin-archive';
import { bare } from '../src/paint/aircraft';
import { bindingsForSkin, packedShader, previewMaterial, skinInfo } from '../src/paint/user-skins';

function dds(width: number, height: number, fourCC = '') {
  const data = new Uint8Array(128);
  const header = new DataView(data.buffer);
  data.set(strToU8('DDS '));
  for (const [pos, value] of [[4, 124], [12, height], [16, width], [76, 32], [80, fourCC ? 4 : 65],
    [88, 32], [92, 0xff0000], [96, 0xff00], [100, 0xff], [104, 0xff000000]])
    header.setUint32(pos, value, true);
  if (fourCC) data.set(strToU8(fourCC), 84);
  return data;
}

test('streamed 8K BGRA rows are averaged to 4K and the source is unchanged', async () => {
  const pixels = new Uint8Array(8192 * 2 * 4);
  pixels.set([0, 0, 240, 32, 0, 160, 0, 64]);
  pixels.set([80, 0, 0, 128, 0, 0, 0, 8], 8192 * 4);
  const zip = zipSync({ 'skin/wing.dds': new Uint8Array([...dds(8192, 2), ...pixels]) });
  const files = await userFiles([new File([zip.slice()], 'aircraft.zip')]);
  const file = files.get('wing.dds')!;
  const image = await readBitmap(file, true, 4096);
  assert.deepEqual([image.width, image.height, image.original], [4096, 1, 8192]);
  assert.deepEqual([...image.data.slice(0, 4)], [60, 40, 20, 58]);
  assert.equal(file.size, 128 + pixels.length);
});

test('BC1, BC2 and BC3 preserve packed surface alpha, even without mip levels', async () => {
  for (const [kind, alpha] of [[1, 255], [3, 170], [5, 109]]) {
    const block = new Uint8Array(kind === 1 ? 8 : 16);
    if (kind === 3) block.fill(0xaa, 0, 8);
    if (kind === 5) block.set([109, 64]);
    block.set([0, 248], block.length - 8);
    const data = new Blob([dds(4, 4, 'DXT' + kind), block]);
    const image = await readBitmap(data, true, 2);
    assert.equal(image.width, 2);
    assert.deepEqual([...image.data], Array(4).fill([255, 0, 0, alpha]).flat());
  }
});

test('RLE TGA handles packets spanning bottom-up rows and rejects truncated input', async () => {
  const hdr = new Uint8Array(18);
  hdr[2] = 10;
  hdr[12] = hdr[14] = 2;
  hdr[16] = 24;
  const bytes = new Uint8Array([130, 0, 0, 200, 0, 140, 0, 0]);
  const result = await readBitmap(new Blob([hdr, bytes]), false, 4096);
  assert.deepEqual([...result.data.slice(0, 8)], [200, 0, 0, 255, 0, 0, 140, 255]);
  await assert.rejects(readBitmap(new Blob([hdr, bytes.slice(0, 7)]), false, 4096));
  await assert.rejects(readBitmap(new Blob([dds(16384, 1)]), true, 4096));
  await assert.rejects(userFiles([new File([bytes], 'broken.zip')]));
});

test('aircraft configuration separates store, missing, damage and surface maps across variants', async () => {
  const source = new Map([
    ['f_111f.blk', new Blob([
      'replace_tex {from:t="f_111f_c*" to:t="body.dds"}',
      'replace_tex {from:t="f_111f_n*" to:t="surface.dds"}',
      'replace_tex {from:t="f_111f_c_dmg*" to:t="damage.dds"}',
      'replace_tex {from:t="aero_3b_c*" to:t="pylon.tga"}',
      'replace_tex {from:t="aero_3b_n*" to:t="absent.dds"}',
    ])],
    ['f_111a.blk', new Blob(['replace_tex {from:t="aero_3b_c*" to:t="other.tga"}'])],
    ...['body.dds', 'surface.dds', 'damage.dds', 'pylon.tga', 'other.tga'].map(s => [s, new Blob()] as const),
  ]);
  const info = skinInfo('f_111f');
  const rules = await bindingsForSkin(source, ['f_111f_c'], new Map(), info);
  assert.deepEqual([...rules], [['f_111f_c', 'body.dds']]);
  assert.deepEqual([...info.extra], [['aero_3b_c', 'pylon.tga']]);
  assert.deepEqual([...info.normals], [['f_111f', 'surface.dds']]);
  assert.deepEqual([...info.missingNormals], [['aero_3b', 'absent.dds']]);
});

test('packed material maps use linear data and the original normal UVs without changing the editor', () => {
  const surface = new T.DataTexture(), base = new T.Texture();
  base.offset.set(0.4, 0.7);
  base.channel = 1;
  const mat = new T.MeshStandardMaterial({ map: new T.Texture(), normalMap: base });
  const preview = previewMaterial(mat, undefined, true, false, 8, surface);
  assert.equal(mat.normalMap, base);
  assert.equal(preview.normalMap!.source, surface.source);
  assert.equal(preview.normalMap!.colorSpace, T.NoColorSpace);
  assert.deepEqual(preview.normalMap!.offset, base.offset);
  assert.equal(preview.normalMap!.channel, 1);
  const frag = packedShader(T.ShaderLib.standard.fragmentShader);
  for (const term of ['wtSurface.a', 'wtSurface.g', '1.0 - wtSurface.r', 'metalnessFactor = wtSurface.b'])
    assert(frag.includes(term), term);
});

test('detached items retain their model-space transform and return to the owner for cleanup', () => {
  const model = new T.Group(), parent = new T.Group(), mesh = new T.Mesh();
  model.position.set(9, 2, 0);
  parent.position.set(0, 4, 3);
  mesh.position.set(1, 2, 3);
  mesh.userData.aircraftMount = 'aero_3b_2';
  model.add(parent);
  parent.add(mesh);
  const { fittings, restore } = bare(model);
  assert.equal(parent.children.length, 0);
  const clone = fittings.get('aero_3b_2')![0].clone();
  assert.deepEqual(clone.children[0].getWorldPosition(new T.Vector3()).toArray(), [1, 6, 6]);
  restore();
  assert.equal(mesh.parent, parent);
});
