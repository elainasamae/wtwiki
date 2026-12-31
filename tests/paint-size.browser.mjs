// Run alongside npm run preview:paint. The width and the height of a decal: in proportion, or each on its own.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';
import { fixStage, viewport } from './paint-stage.mjs';

const { createCanvas } = createRequire(import.meta.url)('@napi-rs/canvas');
const url = process.env.PAINT_URL || 'http://127.0.0.1:5192/paint/';
const browser = await chromium.launch({
  args: (process.env.PAINT_GPU || '--enable-unsafe-swiftshader').split(' '),
});
const page = await (await browser.newContext({ viewport })).newPage(),
  errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const ready = () =>
  page.waitForFunction(() => /就绪|恢复/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 60000 });
const set = async (id, value) => {
  await page.fill('#' + id, String(value));
  await page.press('#' + id, 'Enter');
};
const size = async () => [parseInt(await page.inputValue('#widthText')), parseInt(await page.inputValue('#heightText'))];
await page.goto(url + '?vehicle=germ_leopard_2a6', { waitUntil: 'commit' });
await ready();
await fixStage(page);
const canvas = createCanvas(200, 100),
  g = canvas.getContext('2d');
g.fillStyle = '#e02020';
g.fillRect(0, 0, 200, 100);
await page.locator('#file').setInputFiles({ name: 'sign.png', mimeType: 'image/png', buffer: canvas.toBuffer('image/png') });
await page.waitForFunction(() => /图片已就绪/.test(document.querySelector('#status').textContent));
await page.locator('#views').getByText('左侧', { exact: true }).click().catch(() => {});
await page.waitForTimeout(800);
await page.mouse.click(410, 68 + 320);
await page.waitForFunction(() => document.querySelector('#layers small')?.textContent === '');
/** The red pixels of the stage: how wide and how high they reach. */
const red = async () => {
  await page.waitForTimeout(900);
  const shot = (await page.locator('#stage').screenshot()).toString('base64');
  return page.evaluate(async (shot) => {
    const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + shot)).blob()),
      c = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height }),
      g = c.getContext('2d');
    g.drawImage(bitmap, 0, 0);
    const { data } = g.getImageData(0, 0, c.width, c.height),
      xs = [], ys = [];
    for (let i = 0; i < data.length; i += 4)
      if (data[i] > 90 && data[i] > data[i + 1] * 2.2 && data[i] > data[i + 2] * 2.2) xs.push((i / 4) % c.width), ys.push(Math.floor(i / 4 / c.width));
    const span = (a) => (a.sort((x, y) => x - y), a[Math.floor(a.length * 0.99)] - a[Math.floor(a.length * 0.01)]);
    return [span(xs), span(ys)];
  }, shot);
};
// In proportion, from either side.
await set('widthText', 60);
assert.deepEqual(await size(), [60, 30]);
await set('heightText', 25);
assert.deepEqual(await size(), [50, 25]);
const before = await red();
// Each on its own.
await page.locator('label:has(#keepRatio)').click();
await set('heightText', 50);
assert.deepEqual(await size(), [50, 50]);
const higher = await red();
assert(higher[1] > before[1] * 1.6 && Math.abs(higher[0] - before[0]) < before[0] * 0.15, `drawn ${before} -> ${higher}`);
await set('widthText', 30);
assert.deepEqual(await size(), [30, 50]);
// Turning keeps the size; so does the wheel's own step, in proportion.
await set('angleText', 20);
assert.deepEqual(await size(), [30, 50]);
await set('angleText', 0);
// The lock keeps the shape as it is now.
await page.locator('label:has(#keepRatio)').click();
await set('widthText', 60);
assert.deepEqual(await size(), [60, 100]);
await page.click('#undo');
assert.deepEqual(await size(), [30, 50]);
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
// A reload brings it back.
await page.waitForTimeout(2500);
await page.reload({ waitUntil: 'commit' });
await ready();
await page.waitForFunction(() => document.querySelector('#layers button'), null, { timeout: 20000 });
await page.locator('#layers button').first().click();
assert.deepEqual(await size(), [30, 50]);
await page.click('#resetImage');
assert.deepEqual(await size(), [80, 40]);
assert.deepEqual(errors, []);
console.log('decal size: all passed', before, higher);
await browser.close();
