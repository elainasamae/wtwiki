import { expect, test } from '@playwright/test';

const bound = { nickname: 'Pilot@live', boundAt: '2026-10-05T00:00:00Z' };
const empty = { nickname: null, boundAt: null };

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route('**/api/accounts/session', (route) =>
    route.fulfill({
      json: { user: { id: 'u1', username: 'member1', role: 'member' } },
    }),
  );
  page.on('pageerror', (error) => {
    throw error;
  });
});

test('a failed binding read does not offer to overwrite an unknown nickname', async ({ page }) => {
  let first = true;
  await page.route('**/api/binding', (route) => {
    const json = first ? {} : bound;
    first = false;
    return route.fulfill({ json });
  });
  await page.goto('/account/');
  const panel = page.locator('.account-binding');
  await expect(panel).toContainText('数据读取失败');
  await expect(panel.getByRole('textbox')).toHaveCount(0);
  await panel.getByRole('button', { name: '重试' }).click();
  await expect(panel.locator('b')).toHaveText(bound.nickname);
});

test('binding requires confirmation of the requested nickname and retains the draft', async ({
  page,
}) => {
  let correct = false;
  await page.route('**/api/binding', (route) =>
    route.fulfill({
      json:
        route.request().method() === 'GET'
          ? empty
          : correct
            ? bound
            : { ...bound, nickname: 'Other' },
    }),
  );
  await page.goto('/account/');
  const panel = page.locator('.account-binding');
  const input = panel.getByRole('textbox');
  await input.fill(' Pilot@live ');
  await panel.getByRole('button', { name: '绑定', exact: true }).click();
  await expect(panel).toContainText('暂时无法确认操作结果');
  await expect(input).toHaveValue(' Pilot@live ');
  correct = true;
  await input.press('Enter');
  await expect(panel.locator('b')).toHaveText(bound.nickname);
});

test('an empty JSON reply does not confirm unbinding', async ({ page }) => {
  let correct = false;
  await page.route('**/api/binding', (route) =>
    route.fulfill({
      json: route.request().method() === 'GET' ? bound : correct ? empty : {},
    }),
  );
  await page.goto('/account/');
  const panel = page.locator('.account-binding');
  const remove = panel.getByRole('button', { name: '解绑' });
  await remove.click();
  await expect(panel).toContainText('暂时无法确认操作结果');
  await expect(panel.locator('b')).toHaveText(bound.nickname);
  correct = true;
  await remove.click();
  await expect(panel.getByRole('textbox')).toBeVisible();
});

test('the fixed admin’s bound player link keeps the account language and encodes the nickname', async ({ page }) => {
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/accounts/session', (route) =>
    route.fulfill({ json: { user: { id: 'u1', username: 'admin', role: 'admin' } } }));
  await page.route('**/api/binding', (route) => route.fulfill({ json: bound }));
  await page.goto('/account/?lang=en');
  await expect(page.locator('.account-binding a')).toHaveAttribute(
    'href',
    '/en/player/?nickname=Pilot%40live',
  );
});

test('the submitted UID application remains unchanged while mail is pending', async ({ page }) => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  await page.route('**/api/uid/blacklist', (r) => r.fulfill({ json: { Players: [] } }));
  await page.route('https://formsubmit.co/**', async (route) => {
    await promise;
    await route.fulfill({ status: 503, json: {}, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.goto('/blacklist/');
  await page.fill('#apply-uid', '54321');
  await page.fill('#apply-nickname', 'Example');
  await page.fill('#apply-reason', 'Example only');
  await page.locator('#apply button[type=submit]').click();
  try {
    await expect(page.locator('#apply form')).toHaveAttribute('aria-busy', 'true');
    for (const id of ['uid', 'nickname', 'reason', 'evidence'])
      await expect(page.locator('#apply-' + id)).not.toBeEditable();
  } finally {
    resolve();
  }
  await expect(page.locator('#apply [role=alert]')).toBeVisible();
  await expect(page.locator('#apply-reason')).toBeEditable();
  await expect(page.locator('#apply-reason')).toHaveValue('Example only');
});
