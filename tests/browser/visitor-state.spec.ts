import { expect, test } from '@playwright/test';
import { allowPlayerPage } from './player-access';

test.use({ serviceWorkers: 'block' });

for (const form of ['feedback', 'blacklist']) {
  test(`${form} draft survives Back and rejected mail, and clears on acceptance`, async ({ page }) => {
    const feedback = form === 'feedback';
    let attempts = 0;
    await page.route('**/*', route => {
      const request = route.request();
      if (['GET', 'HEAD'].includes(request.method())) return route.fallback();
      if (new URL(request.url()).hostname !== 'formsubmit.co') return route.abort();
      return route.fulfill({ json: { success: ++attempts === 2 } });
    });
    await page.goto('/' + form + '/');
    const input = page.locator(feedback ? '#feedback-content' : '#apply-reason');
    const panel = page.locator(feedback ? '.feedback-panel' : '#apply');
    const submit = panel.locator('[type=submit]');
    if (!feedback) {
      await page.locator('#apply-uid').fill('12345678');
      await page.locator('#apply-nickname').fill('WTwiki_QA');
      await page.locator('#apply-evidence').fill('https://example.org/');
    }
    const draft = '临时草稿，离开后返回继续填写。';
    await input.fill(draft);
    await page.locator('a.site-brand:visible').first().click();
    await page.waitForURL('**/');
    await page.goBack();
    await expect(input).toHaveValue(draft);
    await expect(panel.locator(feedback ? '.feedback-actions span' : '.uid-character-count')).toContainText('15 /');
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect.poll(() => attempts).toBe(1);
    await expect(submit).toBeEnabled();
    await page.reload();
    await expect(input).toHaveValue(draft);
    if (!feedback) await expect(page.locator('#apply-evidence')).toHaveValue('https://example.org/');
    await submit.click();
    await expect(panel.locator('[role=status]')).toBeVisible();
    await page.reload();
    await expect(input).toHaveValue('');
    if (feedback) await expect(submit).toBeDisabled();
    else await expect(page.locator('#apply-uid')).toHaveValue('');
    expect(attempts).toBe(2);
  });
}

test('valid replay link options take precedence over local settings, invalid ones fall back', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('wt-replay-settings', JSON.stringify({ mode: 'all', limit: '50' }));
  });
  const selects = page.locator('.replay-search select');
  const only = page.locator('.replay-only-performance input');
  await page.goto('/replays/?mode=tank_realistic&limit=1&onlyWithPerformance=1&vehicle=2S38');
  await expect(selects.first()).toHaveValue('tank_realistic');
  await expect(selects.last()).toHaveValue('1');
  await expect(only).toBeChecked();
  await expect(page.getByLabel('按载具筛选')).toHaveValue('2S38');
  await page.goto('/replays/?mode=constructor&limit=-1&onlyWithPerformance=0');
  await expect(selects.first()).toHaveValue('all');
  await expect(selects.last()).toHaveValue('50');
  await expect(only).not.toBeChecked();
});

test('registration rechecks a retained confirmation after a mode switch', async ({ page }) => {
  await page.goto('/account/');
  const register = page.locator('.account-tabs button').last();
  const confirm = page.locator('#account-confirm');
  await register.click();
  await page.locator('#account-password').fill('Sample-only1');
  await confirm.fill('Sample-only2');
  await confirm.blur();
  await expect(confirm).toHaveAttribute('aria-invalid', 'true');
  await page.locator('.account-tabs button').first().click();
  await register.click();
  await expect(page.locator('#account-confirm-rule')).toBeVisible();
  await expect(confirm).toHaveAttribute('aria-invalid', 'true');
  await confirm.fill('Sample-only1');
  await expect(page.locator('#account-confirm-rule')).toBeHidden();
});

test('player query needs a non-whitespace nickname', async ({ page }) => {
  await allowPlayerPage(page);
  await page.goto('/player/');
  const input = page.locator('.replay-name input');
  const submit = page.locator('.replay-search-actions [type=submit]');
  await input.fill('  　 ');
  await expect(submit).toBeDisabled();
  await input.fill('  WTwiki_QA  ');
  await expect(submit).toBeEnabled();
});
