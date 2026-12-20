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
  await expect(page.getByRole('heading', { name: 'Ask StudyStein to do something' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Natural-language request' })).toBeVisible();

  // Check Quiz tab strictly omits any difficulty selector
  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Knowledge Quiz' }).click();
  await expect(page.getByRole('heading', { name: 'Student Knowledge Check' })).toBeVisible();
  await expect(page.getByLabel(/difficulty/i)).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: '3D Explorer' }).click();
  await expect(page.getByRole('heading', { name: 'Dynamic 3D Explorer' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '3D object breakdown request' })).toBeVisible();

  // Check Physics Sim & Animation Studio render cleanly
  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Physics Sim' }).click();
  await expect(page.getByRole('heading', { name: 'AI Physics Simulation Lab' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Physics simulation request' })).toBeVisible();
  await expect(page.getByText(/Unsupported requests trigger a clarification/)).toBeVisible();

  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Animations' }).click();
  await expect(page.getByLabel('CONCEPT OR TOPIC')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate Animation' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Export WebM Clip' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Load Schematic Demo' })).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Problem Visualizer' }).click();
  await expect(page.getByRole('heading', { name: 'Problem Visualization & Guided Hints' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Visualize Problem' })).toBeDisabled();

  expect(errors).toEqual([]);
});

test('unauthenticated users cannot select the Admin workspace', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
  }
  await expect(page.getByRole('group', { name: 'Workspace selector' }).getByRole('button', { name: 'Admin' })).toHaveCount(0);
});
