import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import type { Surface } from '../src/paint/brush';
import { findAgain, findParts, otherOnes } from '../src/paint/parts';
import { cutOff, dotsOf, roomsFor, scattered, type Dot } from '../src/paint/fit';

test('a welded fuselage lock follows UV seams and can still open a pre-split project', () => {
  // All five triangles meet the body at the same physical vertices but have distinct UVs.
  const surface = {
    partOf: new Int16Array(5),
    places: new Float32Array([
      -8, 0, -1, -8, 0, 1, 5, 0, 0, -8, 0, -1, -8, 0, -4, -7, 0, -1, -8, 0, 1, -7, 0, 1, -8, 0, 4,
      -8, 0, -1, 3, 0, -10, 2, 0, -1, -8, 0, 1, 2, 0, 1, 3, 0, 10,
    ]),
    texels: Float32Array.from({ length: 30 }, (_, i) => i),
  } as Surface;
  const old = findParts(surface),
    now = findParts(surface, true);
  assert.equal(new Set(old.group).size, 1);
  const [body, left, right, wing, opposite] = now.group;
  assert.equal(new Set(now.group).size, 5);
  assert.equal(now.block(left).wing, '平尾');
  assert.equal(now.block(wing).wing, '机翼');
  assert.equal(otherOnes(now)(left), right);
  assert.equal(otherOnes(now)(wing), opposite);
  assert.equal(findAgain(now, body, old.block(body)), body);
  assert.equal(findAgain(now, left, now.block(left)), left);
});

test('a transparent image keeps single-pixel lines and clipping at both ends', () => {
  const image = createCanvas(1536, 512),
    ctx = image.getContext('2d');
  ctx.fillStyle = 'rgba(255, 0, 0, 0.5)';
  ctx.fillRect(0, 277, 1536, 1);
  const { quick, detail } = dotsOf(image as unknown as HTMLCanvasElement);
  const good = new Uint8Array(100).fill(1),
    ground = { cols: 100, rows: 1, width: 1, height: 1, good };
  for (const dots of [quick, detail]) {
    good.fill(1);
    assert.equal(cutOff(ground, dots, [1, 1]), 0);
    good.fill(0, 0, 5);
    good.fill(0, 95);
    const lost = cutOff(ground, dots, [1, 1]);
    assert(lost > 0.07 && lost < 0.13, String(lost));
  }
});

test('the search for a whole picture gives the same places in any order of its dots and with a least size', () => {
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const dots: Dot[] = [];
  for (let y = 0; y < 24; y++)
    for (let x = 0; x < 24; x++)
      if (((x >> 2) + (y >> 3)) % 3) dots.push([(x + 0.5) / 24 - 0.5, 0.5 - (y + 0.5) / 24]);
  const mixed = scattered(dots);
  assert.equal(mixed.length, dots.length);
  assert.equal(new Set(mixed).size, dots.length);
  assert.deepEqual(scattered([]), []);
  let large = 0,
    crowded = 0;
  for (const holes of [0, 2, 6, 15, 40, 90]) {
    const cols = 90 + holes,
      rows = 48,
      good = new Uint8Array(cols * rows).fill(1);
    for (let k = 0; k < holes; k++) {
      const left = Math.floor(random() * (cols - 6)),
        top = Math.floor(random() * (rows - 4));
      for (let y = top; y < top + 3; y++) good.fill(0, y * cols + left, y * cols + left + 4);
    }
    const ground = { cols, rows, width: cols / 60, height: rows / 60, good };
    for (const size of [[0.5, 0.3], [0.9, 0.2], [2, 1]] as [number, number][]) {
      const all = roomsFor(ground, dots, size);
      assert.deepEqual(roomsFor(ground, mixed, size), all);
      for (const least of [0.99, 0.6]) {
        const wanted = all.filter(({ scale }) => scale >= least);
        assert.deepEqual(roomsFor(ground, mixed, size, undefined, least), wanted);
        if (least > 0.9) {
          large += wanted.length;
          // Here smaller places nearby push large ones off the list; they must do so without being asked for.
          crowded += +(all.length === 18 && wanted.length > 0 && wanted.length < 4);
        }
      }
    }
  }
  assert(large > 0 && crowded > 0);
});
