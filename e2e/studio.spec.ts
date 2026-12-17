import { expect, test } from '@playwright/test';

test('teacher can inspect the unified creation workspace and select export formats', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Make a lesson come alive.' })).toBeVisible();
  await expect(page.getByLabel('TOPIC')).toBeVisible();
  await expect(page.getByLabel('SUBJECT')).toBeVisible();
  await expect(page.getByLabel('GRADE')).toBeVisible();
  await expect(page.getByLabel('CURRICULUM')).toBeVisible();
  const ppt = page.getByRole('button', { name: /Editable PowerPoint/ });
  await expect(ppt).toHaveAttribute('aria-pressed', 'true');
  await ppt.click();
  await expect(ppt).toHaveAttribute('aria-pressed', 'false');
  await page.getByLabel('CURRICULUM').selectOption({ label: 'State Board' });
  await expect(page.getByLabel('CURRICULUM')).toHaveValue('State Board');
});

test('teacher can open projects and provider settings', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
  }
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'My Projects' }).click();
  await expect(page.getByRole('heading', { name: 'My Projects' })).toBeVisible();
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
  }
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByText('API keys stay server-side')).toBeVisible();
});
