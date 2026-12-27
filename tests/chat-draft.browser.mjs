// Run with node tests/chat-draft.browser.mjs. All requests stay in the fixture.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ locale: 'zh-CN' });
  const sent = [];
  await page.route('**/*', route => {
    const request = route.request();
    if (request.isNavigationRequest()) {
      return route.fulfill({ contentType: 'text/html', body: '<html lang="zh-CN"><body></body></html>' });
    }
    if (request.method() === 'POST') {
      sent.push(request.postDataJSON());
      return route.fulfill({ json: { reply: 'ok' }, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    return route.abort();
  });
  await page.goto('https://fixture.invalid/');
  await page.addScriptTag({ path: process.env.QA_WIDGET ||
    fileURLToPath(new URL('../tools/chat-assistant/widget.js', import.meta.url)) });
  const chat = page.locator('#wtwiki-chat');
  const input = chat.locator('textarea');
  const file = chat.locator('input[type=file]');
  const preview = chat.locator('.preview');
  const send = chat.locator('.send');
  const reset = chat.locator('.reset');
  await page.evaluate(() => {
    window.pageKeys = [];
    document.addEventListener('keydown', event => window.pageKeys.push(event.key));
    window.WTWIKIChat.open();
  });
  await input.pressSequentially('et]38');
  await input.press('Control+z');
  assert.notEqual(await input.inputValue(), 'et]38');
  await input.press('Control+y');
  await expect(input).toHaveValue('et]38');
  assert.deepEqual(await page.evaluate(() => window.pageKeys), []);

  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    return canvas.toDataURL().split(',')[1];
  });
  const upload = buffer => file.setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer });
  const good = () => upload(Buffer.from(png, 'base64'));
  await good();
  await expect(preview).toBeVisible();
  await reset.click();
  await expect(input).toHaveValue('');
  await expect(preview).toBeHidden();
  await expect(send).toBeDisabled();

  for (const invalid of [Buffer.alloc(5 * 1024 * 1024 + 1), Buffer.from('broken')]) {
    await input.fill('保留草稿');
    await good();
    await expect(preview).toBeVisible();
    await upload(invalid);
    await expect(preview).toBeHidden();
    await expect(input).toHaveValue('保留草稿');
    await send.click();
    await expect(chat.locator('.log')).toContainText('ok');
    assert.equal(sent.at(-1).message, '保留草稿');
    assert.equal(sent.at(-1).image, undefined);
    await reset.click();
  }
  assert.equal(sent.length, 2);
  assert.notEqual(sent[0].session, sent[1].session);

  // Hold the decoder callback until a new conversation has already started.
  await page.evaluate(() => {
    const OriginalImage = window.Image;
    window.Image = class extends OriginalImage {
      set onload(handler) {
        super.onload = () => { window.finishDecode = () => handler.call(this); };
      }
    };
    window.restoreImage = () => { window.Image = OriginalImage; };
  });
  await input.fill('图片正在读取');
  await good();
  await page.waitForFunction(() => !!window.finishDecode);
  await expect(send).toBeDisabled();
  await input.press('Enter');
  await expect(input).toHaveValue('图片正在读取');
  await reset.click();
  await page.evaluate(() => { window.restoreImage(); window.finishDecode(); });
  await expect(preview).toBeHidden();
  await expect(send).toBeDisabled();
  await good();
  await expect(preview).toBeVisible();
  await send.click();
  await expect(chat.locator('.log')).toContainText('ok');
  assert.equal(sent.length, 3);
  assert.ok(sent.at(-1).image.data);
  console.log('PASS keyboard, reset, failed image replacement, late decode and reattachment');
} finally {
  await browser.close();
}
