// Run against npm run preview:paint or PAINT_URL=https://wtwikiapp.com/paint/
import { chromium } from '@playwright/test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import { fixStage, tool } from './paint-stage.mjs';

const url = new URL(process.env.PAINT_URL || 'http://127.0.0.1:5192/paint/');
url.searchParams.set('vehicle', 'f_111f');
const width = 820, height = 622;
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 820 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', e => errors.push(e.message));

async function pixels(el) {
  const box = await page.locator(el).boundingBox();
  const clip = { x: Math.round(box.x), y: Math.round(box.y), width, height };
  const image = await loadImage(await page.screenshot({ clip }));
  const ctx = createCanvas(width, height).getContext('2d');
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, width, height).data;
}

// Compare the location of the stroke and the model shading, allowing for AA and mipmaps.
function compare(stage, preview) {
  const red = (a, i) => a[i] > 150 && a[i] > a[i + 1] * 1.5 && a[i] > a[i + 2] * 1.5;
  let overlap = 0, painted = 0, samples = 0, difference = 0;
  for (let i = 0; i < stage.length; i += 4) {
    const a = red(stage, i), b = red(preview, i);
    if (a || b) painted++;
    if (a && b) overlap++;
    if (stage[i + 1] >= 200) continue;
    for (let c = i; c < i + 3; c++) difference += Math.abs(stage[c] - preview[c]);
    samples += 3;
  }
  assert(overlap > 50 && overlap / painted > 0.65, `paint overlap ${overlap}/${painted}`);
  assert(difference / samples < 7, `mean channel difference ${difference / samples}`);
}

async function stroke(view, start, end, y) {
  await page.getByText(view, { exact: true }).click();
  await tool(page, 0);
  const box = await page.locator('#stage canvas').boundingBox();
  await page.mouse.move(box.x + start * width, box.y + y * height);
  await page.mouse.down();
  await page.mouse.move(box.x + end * width, box.y + y * height, { steps: 16 });
  await page.mouse.up();
  await page.mouse.move(1000, 100);
}

async function roundTrip(parts) {
  const download = page.waitForEvent('download', { timeout: 90000 });
  await page.click('#save');
  const saved = await download;
  const zip = await readFile(await saved.path());
  const files = unzipSync(zip, { filter: f => f.name.endsWith('.blk') });
  const blk = new TextDecoder().decode(files['WTWIKI_f_111f/f_111f.blk']);
  assert.deepEqual([...blk.matchAll(/from:t="([^"]+)\*"/g)].map(m => m[1]), parts);
  const stage = await pixels('#stage canvas');
  await page.getByRole('button', { name: '本地涂装', exact: true }).click();
  await page.locator('.studio-files input').first().setInputFiles({
    name: saved.suggestedFilename(), mimeType: 'application/zip', buffer: zip,
  });
  await page.locator('.studio-skin canvas').waitFor();
  compare(stage, await pixels('.studio-skin canvas'));
  await page.locator('.studio-skin summary').click();
  const rows = await page.locator('.studio-skin details div').allTextContents();
  assert.equal(rows.length, 3);
  for (const part of parts) assert(rows.includes(part + ' → ' + part + '.tga'));
  assert.equal(rows.filter(row => row.endsWith('原装贴图')).length, 3 - parts.length);
  await page.locator('.studio-skin select').selectOption('1');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.studio-skin', { state: 'detached' });
  const restored = await pixels('#stage canvas');
  assert(stage.every((v, i) => v === restored[i]), 'draft changed after preview');
  console.log('F-111F local preview passed', parts);
}

try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#status')?.textContent.includes('就绪'), null, { timeout: 90000 });
  await fixStage(page);
  await page.uncheck('#preview');
  await page.addStyleTag({ content: `.studio-skin{width:900px!important;max-height:96vh!important}
    .studio-skin canvas{width:${width}px!important;height:${height}px!important}` });
  await page.fill('#size', '38');
  await stroke('俯视', 0.415, 0.435, 0.31);
  await roundTrip(['f_111f_c']);
  await stroke('俯视', 0.46, 0.62, 0.5);
  await stroke('仰视', 0.5, 0.71, 0.485);
  await roundTrip(['f_111f_c', 'f_111f_body2_c', 'f_111f_hatch_c']);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
