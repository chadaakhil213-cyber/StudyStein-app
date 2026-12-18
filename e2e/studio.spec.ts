import { expect, test } from '@playwright/test';

test('teacher can inspect the unified creation workspace and select export formats', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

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

  // Verify Teacher Quiz Creator exposes difficulty and default count 10
  await page.getByRole('button', { name: 'Quiz & Assessment Creator' }).click();
  await expect(page.getByLabel('DIFFICULTY')).toHaveValue('mixed');
  await expect(page.getByLabel('QUESTION COUNT (DEFAULT 10)')).toHaveValue('10');

  expect(errors).toEqual([]);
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

test('student workspace enforces no quiz difficulty control and renders interactive studios', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
  }
  await page.getByRole('group', { name: 'Workspace selector' }).getByRole('button', { name: 'Student' }).click();
  await expect(page.getByRole('heading', { name: /Master any chapter/i })).toBeVisible();

  // Check Quiz tab strictly omits any difficulty selector
  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Knowledge Quiz' }).click();
  await expect(page.getByRole('heading', { name: 'Student Knowledge Check' })).toBeVisible();
  await expect(page.getByLabel(/difficulty/i)).toHaveCount(0);

  // Check Physics Sim & Animation Studio render cleanly
  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Physics Sim' }).click();
  await expect(page.getByRole('heading', { name: 'Interactive Physics Simulation Lab' })).toBeVisible();

  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Animations' }).click();
  await page.getByRole('button', { name: 'Load Schematic Demo' }).click();
  await expect(page.getByText(/Honest Scope Note:/)).toBeVisible();

  expect(errors).toEqual([]);
});

test('admin workspace renders only Not Configured Yet', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
  }
  await page.getByRole('group', { name: 'Workspace selector' }).getByRole('button', { name: 'Admin' }).click();
  await expect(page.getByText('Not Configured Yet')).toBeVisible();
});
