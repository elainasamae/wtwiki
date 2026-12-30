import type { Page } from '@playwright/test';

/** Types into the tech tree's search field. On narrow screens it opens from the magnifier first. */
export async function searchTree(page: Page, text: string) {
  await page.locator('.vehicle-card').first().waitFor();
  const opener = page.locator('.mt-search[aria-expanded="false"]');
  if (await opener.isVisible()) await opener.click();
  await page.getByRole('textbox', { name: '搜索载具', exact: true }).fill(text);
}
