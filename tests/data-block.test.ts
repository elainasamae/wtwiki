import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeDataBlock, isDataBlock, type DataBlock } from '../src/self-host/data-block';
import { bbf3, fat, type Block } from './helpers/data-block';

const plain = (block: DataBlock): unknown => ({ ...Object.fromEntries(block.fields), ...Object.fromEntries(block.children.map((child) => [child.name, plain(child)])) });
const sample: Block = {
  nick: '雷霆Pilot', exp: 14_482_500, exact: 0.5, online: true, muted: false, wide: 5_000_000_000n, below: -7,
  summary: { pvp_played: { arcade: { victories: 12, tank: { timePlayed: 3600 } }, empty: {} } },
  long: 'x'.repeat(300),
};
const expected = { ...sample, wide: '5000000000' };

for (const [name, write] of [['FAT', fat], ['BBF3', bbf3]] as const) {
  test(`${name}: values of every kind and nested blocks come back`, () => {
    const bytes = write(sample);
    assert.ok(isDataBlock(bytes));
    assert.deepEqual(plain(decodeDataBlock(bytes)), expected);
    // Also as a part of a larger buffer, as the network hands it over.
    const shifted = new Uint8Array(bytes.length + 5);
    shifted.set(bytes, 3);
    assert.deepEqual(plain(decodeDataBlock(shifted.subarray(3, 3 + bytes.length))), expected);
  });
  test(`${name}: a field that stands several times keeps its first value`, () => {
    const block = decodeDataBlock(write({ titles: { name: ['title_a', 'title_b'] }, one: 1 }));
    assert.deepEqual(plain(block), { titles: { name: 'title_a' }, one: 1 });
  });
  test(`${name}: a cut answer is refused, never read in part`, () => {
    const bytes = write(sample);
    for (let length = 1; length < bytes.length; length += 7) assert.throws(() => decodeDataBlock(bytes.subarray(0, length)), `${length} bytes`);
  });
}

test('BBF3: more names than a small count holds, in many hash buckets', () => {
  const many = Object.fromEntries(Array.from({ length: 700 }, (_, index) => [`unit_${index}`, { flyouts: index, name: `Vehicle ${index}` }]));
  assert.deepEqual(plain(decodeDataBlock(bbf3(many, 256))), many);
});
test('text, JSON and pages are no data blocks', () => {
  for (const text of ['{"result":{"success":false}}', '!ERROR:BAD_ACTION', '<html>', ''])
    assert.equal(isDataBlock(new TextEncoder().encode(text)), false, text);
});
