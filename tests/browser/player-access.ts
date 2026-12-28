import type { Page } from '@playwright/test';

// Tests of the surrounding UI can open the restricted tab without contacting a real account.
export async function allowPlayerPage(page: Page) {
  await page.route('**/api/player-access', (route) => route.fulfill({ status: 204 }));
  await page.route(/\/api\/player-(stats|search)\?/, (route) => route.fulfill({ status: 503, json: {} }));
}
