import test from 'node:test';
import assert from 'node:assert/strict';
import { restingSpot } from '../tools/chat-assistant/mio/clearance.js';

const desktop = { width: 1440, top: 6, bottom: 892, x: 1272, y: 738, size: 154 };
const phone = { width: 390, top: 60, bottom: 750, x: 298, y: 664, size: 86 };
const inside = (view, { x, y, size }) => {
  assert.ok(size >= 44 && x >= 0 && y >= view.top);
  assert.ok(x + size <= view.width && y + size <= view.bottom);
};

test('Mio uses the saved position again once a temporary obstruction goes away', () => {
  const view = { ...desktop, x: 780, y: 450 };
  const card = { left: 770, top: 480, right: 950, bottom: 565 };
  const moved = restingSpot(view, [card]);
  inside(view, moved);
  assert.ok(moved.y + moved.size <= card.top || moved.y >= card.bottom);
  assert.deepEqual(restingSpot(view, []), { x: 780, y: 450, size: 154 });
});

test('Mio leaves the phone tree info button and vehicle cards clickable', () => {
  const obstacles = [
    { left: 179, top: 691, right: 335, bottom: 765 },
    { left: 309, top: 728, right: 331, bottom: 746 },
    { left: 345, top: 691, right: 501, bottom: 765 },
  ];
  const moved = restingSpot(phone, obstacles);
  inside(phone, moved);
  assert.equal(moved.size, phone.size);
  assert.ok(moved.y + moved.size <= 691);
});

test('a busy desktop can use the empty space above the assistant menu', () => {
  const view = { ...desktop, sidebar: { left: 0, width: 216 } };
  const moved = restingSpot(view, [
    { left: 236, top: 0, right: 1428, bottom: 900 },
    { left: 12, top: 0, right: 202, bottom: 496 },
    { left: 12, top: 724, right: 202, bottom: 900 },
  ]);
  inside(view, moved);
  assert.equal(moved.size, 154);
  assert.ok(moved.x + moved.size < 216 && moved.y > 496 && moved.y + moved.size < 724);
});

test('a full-screen table cannot remove the assistant or cover the small action key', () => {
  const moved = restingSpot(phone, [
    { left: 0, top: 0, right: 390, bottom: 844 },
    { left: 340, top: 682, right: 389, bottom: 745 },
  ]);
  inside(phone, moved);
  assert.ok(moved.x + moved.size <= 340 || moved.y + moved.size <= 682);
});

test('short landscape uses the reserved branch toolbar slot unless a control occupies it', () => {
  const slot = { x: 518, y: 102 };
  const view = { width: 568, top: 60, bottom: 270, x: 484, y: 192, size: 78, slot };
  const controls = [
    { left: 8, top: 60, right: 433, bottom: 96 },
    { left: 317, top: 104, right: 502, bottom: 144 },
  ];
  assert.deepEqual(restingSpot(view, controls), { ...slot, size: 44 });
  const occupied = restingSpot(view, [...controls, { left: 518, top: 100, right: 562, bottom: 148 }]);
  assert.ok(occupied.y >= 148 || occupied.x + occupied.size <= 518);
});

test('when both edges are busy a gap between controls takes priority over a flag', () => {
  const view = { width: 568, top: 60, bottom: 222, x: 484, y: 144, size: 78 };
  const result = restingSpot(view, [
    { left: 0, top: 56, right: 248, bottom: 230 },
    { left: 320, top: 56, right: 568, bottom: 230 },
  ]);
  inside(view, result);
  assert.ok(result.x >= 248 && result.x + result.size <= 320);
});
