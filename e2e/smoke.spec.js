import { expect, test } from '@playwright/test';

test('every project page loads and its service is live', async ({ page }) => {
  for (const panel of ['regulens', 'fraud', 'gateway', 'story']) {
    await page.goto(`/#${panel}`);
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('.panel-head .status-ready')).toBeVisible({ timeout: 60_000 });
  }
});
