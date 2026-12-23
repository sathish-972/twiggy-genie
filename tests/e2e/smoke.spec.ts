import { expect, test } from '@playwright/test';
test('home page renders Twiggy Genie navigation and search', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Twiggy Genie' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Good food/ })).toBeVisible();
  await expect(page.getByLabel('Delivery city')).toBeVisible();
  await expect(page.getByLabel('Search for a dish or restaurant')).toBeVisible();
  await page.getByRole('link', { name: 'North Indian' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page).toHaveURL(/login\?next=/);
});
