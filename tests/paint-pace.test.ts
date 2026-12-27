import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { widen } from '../src/paint/brush';
import { fieldOf, partialView } from '../src/paint/pace';
import { cut } from '../src/paint/sight';
import { joined } from '../src/paint/sheets';

/** Numbers that look random and are the same each time. */
function dice(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

test('a partial draw skips distant triangles, follows the camera and restores the model', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const view = { camera, x: 0, y: 0, width: 400, height: 400 },
    field = { left: 190, low: 190, right: 210, top: 210 },
    source = new T.BufferGeometry(),
    repeat = (start: number) => Array.from({ length: 1536 }, (_, i) => start + (i % 3));
  source.setAttribute(
    'position',
    new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 6, 0, 0, 7, 0, 0, 6, 1, 0], 3),
  );
  source.setIndex([...repeat(0), ...repeat(3)]);
  const mesh = new T.Mesh(source),
    scene = new T.Scene().add(mesh),
    partial = partialView();
  function expectOnly(start: number) {
    partial(scene, view, field, () => {
      const { index, drawRange } = mesh.geometry;
      assert.deepEqual([...index!.array.slice(0, drawRange.count)], repeat(start));
      assert.equal(mesh.geometry.attributes.position, source.attributes.position);
    });
    assert.equal(mesh.geometry, source);
  }
  expectOnly(0);
  camera.position.x = 6;
  camera.updateMatrixWorld();
  expectOnly(3);
  mesh.position.x = 6;
  scene.updateMatrixWorld();
  expectOnly(0);
  assert.throws(
    () =>
      partial(scene, view, field, () => {
        throw Error('draw failed');
      }),
    /draw failed/,
  );
  assert.equal(mesh.geometry, source);
  assert.deepEqual([...source.index!.array], [...repeat(0), ...repeat(3)]);
});

test('partial draws keep near-plane crossings and respect reflected views with an offset', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 100);
  const view = { camera, x: 50, y: 30, width: 400, height: 400 };
  const field = { left: 340, low: 220, right: 360, top: 240 };
  const source = new T.BufferGeometry();
  source.setAttribute('position', new T.Float32BufferAttribute([
    5, 0, 0, 6, 0, 0, 5, 1, 0,
    -5, 0, 0, -6, 0, 0, -5, 1, 0,
    9, 0, 9.95, 10, 0, 0, 9, 1, 0,
    15, 0, -11, 10, 0, 0, 9, 1, 0,
  ], 3));
  const run = (start: number) => Array.from({ length: 768 }, (_, i) => start + (i % 3));
  source.setIndex([0, 3, 6, 9].flatMap(run));
  const mesh = new T.Mesh(source);
  const scene = new T.Scene().add(mesh);
  const partial = partialView();
  for (const z of [10, -10]) {
    camera.position.z = z;
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    partial(scene, view, field, () => {
      const { index, drawRange } = mesh.geometry;
      assert.deepEqual([...index!.array.slice(0, drawRange.count)],
        (z > 0 ? [0, 6] : [3, 9]).flatMap(run));
    });
    assert.equal(mesh.geometry, source);
  }
});

test('clipping reuses contained polygons and interpolates texture coordinates across an edge', () => {
  const triangle = [0, 0, 1, 0, 0, 2, 0, 1, 1, 0, 0, 2, 1, 0, 1];
  assert.equal(cut(triangle, 5, [1, 0, 0, 0]), triangle);
  assert.deepEqual(
    cut(triangle, 5, [1, 0, 0, -1]),
    [1, 0, 1, 0.5, 0, 2, 0, 1, 1, 0, 1, 1, 1, 0.5, 0.5],
  );
  assert.deepEqual(cut(triangle, 5, [1, 0, 0, -3]), []);
});

test('changed squares go to the graphics card once each, in rectangles', () => {
  const next = dice(7),
    across = 16;
  for (let round = 0; round < 40; round++) {
    const squares = new Set<number>();
    for (let k = 0; k < 90; k++) squares.add(Math.floor(next() * across * across));
    const sent: number[] = [];
    for (const [x, y, w, h] of joined(squares, across)) {
      assert(x + w <= across);
      for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) sent.push(v * across + u);
    }
    assert.deepEqual(
      sent.sort((a, b) => a - b),
      [...squares].sort((a, b) => a - b),
    );
  }
  assert.deepEqual(joined([0, 1, 2, 16, 17, 18, 32, 33, 34], across), [[0, 0, 3, 3]]);
});

test('the greatest and the least value around each cell', () => {
  const next = dice(11),
    [cols, rows] = [23, 17];
  const values = Float32Array.from({ length: cols * rows }, () => {
    const value = next();
    return value < 0.2 ? -Infinity : value > 0.9 ? Infinity : Math.round(value * 9) - 4;
  });
  for (const [reachX, reachY] of [
    [0, 0],
    [1, 3],
    [5, 2],
    [40, 40],
  ])
    for (const least of [false, true]) {
      const found = widen(values, cols, rows, reachX, reachY, least);
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          let best = values[y * cols + x];
          for (let v = Math.max(0, y - reachY); v <= Math.min(rows - 1, y + reachY); v++)
            for (let u = Math.max(0, x - reachX); u <= Math.min(cols - 1, x + reachX); u++)
              best = (least ? Math.min : Math.max)(best, values[v * cols + u]);
          assert.equal(found[y * cols + x], best);
        }
    }
});

test('where something in space shows in a view', () => {
  const camera = new T.PerspectiveCamera(90, 2, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const view = { camera, x: 100, y: 50, width: 400, height: 200 },
    box = (...at: number[]) =>
      new T.Box3(new T.Vector3(...at.slice(0, 3)), new T.Vector3(...at.slice(3)));
  // Ten metres away the view is 40 by 20 metres large.
  const field = fieldOf(box(-1, -1, 0, 1, 1, 0), view)!;
  assert.deepEqual(field, { left: 288, low: 138, right: 312, top: 162 });
  assert.equal(fieldOf(box(60, 0, 0, 61, 1, 0), view), undefined);
  assert.equal(fieldOf(new T.Box3(), view), undefined);
  // Around the eye it can be anywhere.
  assert.deepEqual(fieldOf(box(-1, -1, 0, 1, 1, 12), view), {
    left: 100,
    low: 50,
    right: 500,
    top: 250,
  });
});
