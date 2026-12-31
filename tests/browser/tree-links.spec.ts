import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/accounts/session', (route) => route.fulfill({ json: { user: null } }));
});

test('a tree link to an unknown vehicle says so, one without its tree finds the vehicle', async ({ page }) => {
  const notice = page.getByRole('status').filter({ hasText: '没有找到链接里的载具，已打开科技树。' });
  for (const query of ['vehicle=', 'vehicle=nonexistent_xyz_999', 'country=germany&type=ground&vehicle=nonexistent_xyz_999']) {
    await page.goto(`/tree/?${query}`);
    await expect(notice).toBeVisible();
    await expect(page.locator('.vehicle-card').first()).toBeVisible();
  }
  await notice.getByRole('button', { name: '关闭' }).click();
  await expect(notice).toHaveCount(0);
  await page.goto('/tree/?country=atlantis&type=ground');
  await expect(page.getByRole('status').filter({ hasText: '没有找到链接里的国家或兵种' })).toBeVisible();
  await page.goto('/tree/?country=sweden&type=boat');
  await expect(page.locator('.tree-notice')).toContainText('没有找到链接里的国家或兵种');
  await expect(page).toHaveURL(/type=ground/);
  const saved = await page.evaluate(() => localStorage.getItem('wt-settings'));
  // The vehicle exists: no country, or the wrong one, is no reason to turn the visitor away.
  for (const query of ['vehicle=germ_leopard_2a6', 'country=usa&type=ground&vehicle=germ_leopard_2a6']) {
    await page.goto(`/tree/?${query}`);
    await expect(page.getByRole('dialog').getByRole('heading', { name: '豹 2A6' })).toBeVisible();
    await expect(page.locator('.vehicle-dialog .detail-links').getByRole('button').first()).toHaveText('复制 ID');
    await expect(page.locator('.vf-compare, .compare-dialog')).toHaveCount(0);
    await expect(page).toHaveURL(url => url.searchParams.get('country') === 'germany' &&
      url.searchParams.get('type') === 'ground' && url.searchParams.get('vehicle') === 'germ_leopard_2a6');
    expect(await page.evaluate(() => localStorage.getItem('wt-settings'))).toBe(saved);
    await expect(notice).toHaveCount(0);
  }
});

test('a vehicle lookup can recover when the matching branch was unavailable', async ({ page }) => {
  let offline = true;
  await page.route('**/germany-ground.json', route => offline ? route.fulfill({ status: 503 }) : route.continue());
  await page.goto('/tree/?vehicle=germ_leopard_2a6');
  await expect(page.locator('.tree-viewport [role=alert]')).toContainText('数据读取失败');
  await expect(page).toHaveURL(/vehicle=germ_leopard_2a6/);
  await expect(page.locator('.tree-notice')).toHaveCount(0);
  offline = false;
  await page.getByRole('button', { name: '重新加载' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: '豹 2A6' })).toBeVisible();
});

test('a bare underscore does not expose every unit ID or trigger a cross-tree search', async ({ page }) => {
  await page.goto('/tree/?country=usa&type=ground');
  await expect(page.locator('.vehicle-card').first()).toBeVisible();
  const search = page.locator('.search-field input');
  await search.fill('_');
  await expect(page.getByText('没有找到匹配载具')).toBeVisible();
  await expect(page.locator('.vehicle-card, .found-elsewhere')).toHaveCount(0);
  await search.fill('us_m2a4');
  await expect(page.locator('[data-vehicle-id="us_m2a4"]').first()).toBeVisible();
});

test('cross-tree search distinguishes an unavailable branch from no matches and retries it', async ({ page }) => {
  let offline = true;
  let reads = 0;
  await page.route('**/germany-ground.json', route => {
    reads++;
    return offline ? route.fulfill({ status: 503 }) : route.continue();
  });
  await page.goto('/tree/?country=usa&type=ground');
  await expect(page.locator('.vehicle-card').first()).toBeVisible();
  const search = page.getByRole('textbox', { name: '搜索载具' });
  await search.fill('germ_leopard_2a6');
  const warning = page.locator('.tree-viewport [role=alert]');
  await expect(warning).toContainText('数据读取失败');
  await expect(page.getByText('没有找到匹配载具')).toHaveCount(0);
  offline = false;
  await warning.getByRole('button', { name: '重新加载' }).click();
  await expect(page.locator('.found-elsewhere button').first()).toContainText('豹 2A6');
  await expect(search).toHaveValue('germ_leopard_2a6');
  expect(reads).toBe(2);
});
