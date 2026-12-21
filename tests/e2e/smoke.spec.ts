import { expect, test } from '@playwright/test';

test('home page renders Twiggy Genie shell', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Twiggy Genie' })).toBeVisible();
  await expect(page.getByText(':3000')).toBeVisible();
  await expect(page.getByText(':4000')).toBeVisible();
  await expect(page.getByText(':4001')).toBeVisible();
});
