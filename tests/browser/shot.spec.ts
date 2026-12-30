import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });

const scene = (page: Page) => page.locator('.shot-scene');
/** The vehicle's exterior is on show and its damage model can be fired at. */
async function ready(page: Page, id: string) {
  await expect(scene(page)).toHaveAttribute('data-exterior', id, { timeout: 45000 });
  await expect(page.getByRole('button', { name: '保护分析' })).toBeVisible({ timeout: 30000 });
}
async function fire(page: Page) {
  const canvas = scene(page).locator('canvas'), box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width * .5, y: box.height * .5 } });
}

test('a shot shows its result through the armour, plays again and is cleared', async ({ page }) => {
  await page.goto('/models/?t=germ_leopard_2a6&a=ussr_t_90m_2020');
  await ready(page, 'germ_leopard_2a6');
  await expect(page.locator('.shot-result')).toContainText('尚未开火');
  await fire(page);
  await expect(page.locator('.shot-verdict')).toBeVisible();
  await expect(page.locator('.shot-log li').first()).toContainText('命中');
  await expect(page.getByRole('button', { name: '外观', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '重播', exact: true }).click();
  await page.getByRole('button', { name: '同一射击重复模拟 100 次' }).click();
  await expect(page.locator('.shot-stats')).toContainText('平均阵亡', { timeout: 20000 });
  await page.getByRole('button', { name: '清除', exact: true }).click();
  await expect(page.locator('.shot-verdict, .shot-stats')).toHaveCount(0);
});

test('the barrel can be shot at along its whole length', async ({ page }) => {
  await page.goto('/models/?t=germ_leopard_2a6&a=ussr_t_90m_2020');
  await ready(page, 'germ_leopard_2a6');
  await page.getByRole('button', { name: '侧面', exact: true }).click();
  // Seen from the side the muzzle is the foremost point that the sight finds.
  const muzzle = () => scene(page).locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const box = canvas.getBoundingClientRect(), found: [number, number][] = [];
    for (let y = .2; y < .8; y += .006) for (let x = .5; x < .99; x += .006) {
      canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left + box.width * x, clientY: box.top + box.height * y, pointerType: 'mouse' }));
      if (canvas.style.cursor === 'crosshair') found.push([x, y]);
    }
    const front = Math.max(...found.map(([x]) => x)), tip = found.filter(([x]) => x > front - .03).map(([, y]) => y).sort((a, b) => a - b);
    return { x: front - .02, y: tip[Math.floor(tip.length / 2)] };
  });
  await expect.poll(async () => (await muzzle()).x, { timeout: 20000 }).toBeGreaterThan(.8);
  const { x, y } = await muzzle(), box = (await scene(page).locator('canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await expect(page.locator('.shot-verdict')).toContainText('模块受损');
  await expect(page.locator('.shot-result .shot-facts').first()).toContainText('炮管');
  await expect(page.locator('.shot-states').last()).toContainText('炮管');
});

test('changing attacker or target clears the shot', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/models/?t=us_m60_120s&aNation=all&tNation=all');
  let target = 'us_m60_120s';
  for (const [label, id] of [['攻击车辆', 'us_m1a2_abrams'], ['目标车辆', 'germ_leopard_2a6']]) {
    await ready(page, target);
    await fire(page);
    await expect(page.locator('.shot-verdict')).toBeVisible();
    const picker = page.getByRole('combobox', { name: label });
    await picker.fill(id);
    await picker.press('Enter');
    await expect(page.locator('.shot-verdict')).toHaveCount(0);
    if (label === '目标车辆') target = id;
  }
  await ready(page, target);
});

test('protection analysis colours the vehicle and tells what the sight is on', async ({ page }) => {
  await page.goto('/models/?t=germ_leopard_2a6&a=ussr_t_90m_2020');
  await ready(page, 'germ_leopard_2a6');
  const toggle = page.getByRole('button', { name: '保护分析' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(scene(page)).toHaveAttribute('data-analysis', 'done', { timeout: 30000 });
  const box = (await scene(page).locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * .5, box.y + box.height * .5);
  await expect(page.locator('.shot-reticle')).toHaveAttribute('data-verdict', /effective|chance/);
  await expect(page.locator('.shot-reticle')).toContainText('毫米');
  await toggle.click();
  await expect(page.locator('[data-analysis]')).toHaveCount(0);
});

test('the round lists its game parameters', async ({ page }) => {
  await page.goto('/models/?t=germ_leopard_2a6&a=ussr_t_90m_2020');
  const facts = page.locator('.ammo-facts');
  await expect(facts).toContainText('弹重');
  await facts.locator('summary').click();
  await expect(facts.locator('.ammo-table .current')).toHaveCount(1);
  await expect(facts).toContainText('跳弹预设');
});

test('the rank filter narrows the vehicles and keeps its choice in the address', async ({ page }) => {
  await page.goto('/models/?t=germ_leopard_2a6&tNation=all');
  const rank = page.getByRole('combobox', { name: '目标等级' });
  await rank.selectOption('3');
  await expect(page).toHaveURL(url => url.searchParams.get('tRank') === '3' && url.searchParams.get('t') !== 'germ_leopard_2a6');
  const targets: { id: string; rank?: number }[] = JSON.parse(readFileSync('Data/shot/rollback-20261111/targets.json', 'utf8')).targets;
  await page.getByRole('combobox', { name: '目标车辆' }).click();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(targets.filter(t => t.rank === 3).length);
});

test('armour and inner parts can be picked on the model and from the list', async ({ page }) => {
  test.setTimeout(90000);
  for (const [mode, count] of [['armor', 100], ['interior', 40]] as const) {
    await page.goto('/models/?t=germ_leopard_2a6&groundView=' + mode);
    await expect(scene(page).locator('[data-exterior=germ_leopard_2a6]')).toBeVisible({ timeout: 45000 });
    const details = page.locator('.inspection-details');
    // Every part of the view is listed, not the liners alone.
    expect(await details.locator('option').count()).toBeGreaterThan(count);
    await fire(page);
    await expect(details.locator('h3')).toBeVisible();
    if (mode === 'armor') await expect(details).toContainText('标称厚度');
  }
});

test('every target has an exterior', () => {
  const catalogue: Record<string, string> = JSON.parse(readFileSync('src/shot/exterior-models.json', 'utf8'));
  const targets: { id: string }[] = JSON.parse(readFileSync('Data/shot/rollback-20261111/targets.json', 'utf8')).targets;
  expect(targets.filter(t => !catalogue[t.id]).map(t => t.id)).toEqual([]);
});

test('targets of other nations load their exteriors and textures', async ({ page }) => {
  test.setTimeout(120000);
  for (const id of ['it_c1_ariete_hitfact_mk2', 'jp_mmpm', 'cn_vn_20']) {
    const failed: string[] = [];
    page.on('response', response => { if (response.status() >= 400 && response.url().includes('/shot/')) failed.push(response.url()); });
    await page.goto('/models/?t=' + id);
    await expect(scene(page)).toHaveAttribute('data-exterior', id, { timeout: 45000 });
    await expect(scene(page).locator('canvas')).toHaveCount(1);
    expect(failed).toEqual([]);
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('a tap fires and the page keeps its width', async ({ page }) => {
    await page.goto('/models/?t=germ_leopard_2a6&a=ussr_t_90m_2020');
    await ready(page, 'germ_leopard_2a6');
    const canvas = scene(page).locator('canvas');
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    await canvas.tap({ position: { x: box.width * .5, y: box.height * .5 } });
    await expect(page.locator('.shot-verdict')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  });
});

test('the example matchup is the T-90M against the German 2A6, which searches find first', async ({ page }) => {
  await page.goto('/models/?tNation=all');
  await expect(page).toHaveURL(url => url.searchParams.get('t') === 'germ_leopard_2a6' && url.searchParams.get('a') === 'ussr_t_90m_2020');
  const picker = page.getByRole('combobox', { name: '目标车辆' });
  for (const name of ['豹2A6', 'Leopard 2A6']) {
    await picker.fill(name);
    await expect(page.getByRole('listbox').getByRole('option').first()).toHaveAttribute('id', /-germ_leopard_2a6$/);
  }
});

test('vehicle pickers list every vehicle when opened and filter as you type', async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.goto('/models/?a=ussr_t_90m_2020&t=germ_leopard_2a6&r=1000&tNation=all');
  const picker = page.getByRole('combobox', { name: '目标车辆' });
  await expect(picker).toHaveValue(/豹 2A6/);
  await picker.click();
  const options = page.getByRole('listbox').getByRole('option');
  expect(await options.count()).toBeGreaterThan(1200);
  await picker.fill('T-72B3');
  await expect(options.first()).toContainText('T-72B3');
  await picker.press('Enter');
  await expect(picker).toHaveValue(/T-72B3/);
  expect(page.url()).toContain('t=ussr_t_72b3');
});

test('confirming Chinese composition does not commit a model or steal keyboard focus', async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/models/?tNation=all');
  const picker = page.getByRole('combobox', { name: '目标车辆' });
  await picker.fill('豹 ２Ａ６');
  await expect(page.getByRole('listbox').getByRole('option').first()).toHaveAttribute('id', /-germ_leopard_2a6$/);
  await picker.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(picker).toBeFocused();
  await expect(page.getByRole('listbox')).toBeVisible();
  await picker.press('Enter');
  await expect(picker).toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await picker.press('ArrowDown');
  await expect(page.getByRole('listbox')).toBeVisible();
  await picker.press('Escape');
  await expect(picker).toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);
});

test('the translated page reaches the paint workshop through the menu only', async ({ page }) => {
  // The button beside the heading was taken off the page on 2026-12-29.
  await page.goto('/en/models/?t=germ_leopard_2a6');
  await expect(page.getByRole('heading', { name: 'Vehicle Models', level: 1 })).toBeVisible();
  await expect(page.locator('main a[href*="/paint/"]')).toHaveCount(0);
  await expect(page.locator('.site-header-nav').getByRole('link', { name: 'Paint Workshop', exact: true }))
    .toHaveAttribute('href', /\/paint\/$/);
});
