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

  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: '3D Anatomy' }).click();
  await expect(page.getByRole('heading', { name: 'AI 3D Explorer' })).toBeVisible();
  await page.getByRole('tab', { name: 'Anatomy Models' }).click();
  await expect(page.getByRole('heading', { name: 'Human Heart' })).toBeVisible();
  await expect(page.getByText(/Simplified illustrative model only/)).toBeVisible();

  // Check Physics Sim & Animation Studio render cleanly
  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Physics Sim' }).click();
  await expect(page.getByRole('heading', { name: 'AI Simulation Lab' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nonlinear Simple Pendulum (RK4 Integration)' })).toBeVisible();

  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Animations' }).click();
  await expect(page.getByLabel('CONCEPT OR TOPIC')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate Animation' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Export full WebM' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Load Schematic Demo' })).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Problem Visualizer' }).click();
  await expect(page.getByRole('heading', { name: 'Problem Visualization & Guided Hints' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Extract from image' })).toBeEnabled();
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

test('student can explore a validated 3D scene, select parts, hide them, and reset the camera', async ({ page }) => {
  await page.route('**/api/visualizations/3d/spec', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      provider: 'test fixture',
      spec: {
        status: 'supported',
        topic: 'Moon phases',
        subject: 'Astronomy',
        grade: '8',
        title: 'Moon phases',
        sceneType: 'schematic',
        explanation: 'The scene shows the relative positions of the Sun, Earth, and Moon.',
        limitationsNote: 'Sizes and distances are simplified and are not to scale.',
        sourceQuotes: [],
        camera: { position: { x: 0, y: 4, z: 8 }, target: { x: 0, y: 0, z: 0 } },
        objects: [
          { id: 'sun', primitive: 'sphere', label: 'Sun', explanation: 'The Sun provides light.', position: { x: -3, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, color: 'gold', canHide: true },
          { id: 'earth', primitive: 'sphere', label: 'Earth', explanation: 'Earth is the observer location.', position: { x: 0, y: 0, z: 0 }, scale: { x: 0.6, y: 0.6, z: 0.6 }, color: 'blue', canHide: true },
        ],
        relationships: [{ from: 'sun', to: 'earth', label: 'illuminates' }],
      },
    }),
  }));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
  }
  await page.getByRole('group', { name: 'Workspace selector' }).getByRole('button', { name: 'Student' }).click();
  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: '3D Anatomy' }).click();
  await page.getByRole('textbox', { name: 'TOPIC', exact: true }).fill('Moon phases');
  await page.getByRole('button', { name: 'Explore in 3D' }).click();
  await expect(page.getByRole('heading', { name: 'Moon phases' }).last()).toBeVisible();
  await expect(page.getByLabel('Interactive schematic 3D model: Moon phases')).toHaveAttribute('data-render-ready', 'true', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Earth', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Earth' })).toBeVisible();
  await page.getByRole('button', { name: 'Hide Earth' }).click();
  await expect(page.getByRole('button', { name: 'Show Earth' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset view' }).click();
});

test('student AI selection configures only a supported deterministic simulation', async ({ page }) => {
  await page.route('**/api/simulations/spec', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      provider: 'test fixture',
      spec: {
        status: 'supported',
        topic: 'Projectile motion',
        subject: 'Physics',
        grade: '9',
        title: 'Launch angle and range',
        explanation: 'Compare how launch speed and angle affect a projectile trajectory.',
        limitationsNote: 'The model uses a flat surface and uniform gravity.',
        model: { id: 'projectile', parameters: { speedMps: 30, launchAngleDeg: 45, gravity: 9.81, airDrag: false } },
      },
    }),
  }));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
  }
  await page.getByRole('group', { name: 'Workspace selector' }).getByRole('button', { name: 'Student' }).click();
  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Physics Sim' }).click();
  await page.getByRole('textbox', { name: 'TOPIC', exact: true }).fill('Projectile motion');
  await page.getByRole('button', { name: 'Find a simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Launch angle and range', level: 2 })).toBeVisible();
  await expect(page.getByText(/a_x = -k·\|v\|·v_x/)).toBeVisible();
  await expect(page.locator('input[type="range"]').first()).toHaveValue('30');
});

test('student can OCR a problem image and review editable text before visualization', async ({ page }) => {
  await page.route('**/api/problem/ocr', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ text: 'A cyclist travels at 4 m/s for 6 seconds. Find the distance.', method: 'Image OCR (test fixture)' }),
  }));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
  }
  await page.getByRole('group', { name: 'Workspace selector' }).getByRole('button', { name: 'Student' }).click();
  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Problem Visualizer' }).click();
  await page.locator('input[aria-label="Upload a problem image for text extraction"]').setInputFiles({
    name: 'question.png',
    mimeType: 'image/png',
    buffer: Buffer.from('test image'),
  });
  await expect(page.locator('#problem-statement')).toHaveValue('A cyclist travels at 4 m/s for 6 seconds. Find the distance.');
  await expect(page.getByText(/Review and correct the text below/)).toBeVisible();
  await page.locator('#problem-statement').fill('A cyclist travels at 4 m/s for 6 seconds. Find the distance from the starting point.');
  await expect(page.getByRole('button', { name: 'Visualize Problem' })).toBeEnabled();
});

test('student can preview moving animation visuals and export the complete sequence as WebM', async ({ page }) => {
  const scene = (id: string, title: string, visuals: Array<Record<string, unknown>>) => ({
    id,
    title,
    durationSec: 4,
    narration: `Narration for ${title}.`,
    subtitle: `Watch the concept in ${title}.`,
    visualCaption: title,
    elements: visuals.map(visual => String(visual.label)),
    visuals,
  });
  await page.route('**/api/animation/plan', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      provider: 'test fixture',
      plan: {
        title: 'Rotational motion',
        subject: 'Physics',
        visualDomain: 'physics',
        summary: 'Gears transfer rotational movement.',
        limitationsNote: 'The schematic does not model real gear teeth or friction.',
        scenes: [
          scene('transfer', 'Transfer motion', [
            { id: 'gear-a', label: 'Driving gear', kind: 'gear', x: 35, y: 38, size: 15, color: 'blue', motion: 'rotate', direction: 1, distance: 0 },
            { id: 'arrow', label: 'Rotation direction', kind: 'arrow', x: 64, y: 42, size: 12, color: 'gold', motion: 'translate', direction: 1, distance: 10 },
          ]),
          scene('response', 'Driven gear', [
            { id: 'gear-b', label: 'Driven gear', kind: 'gear', x: 48, y: 42, size: 18, color: 'indigo', motion: 'rotate', direction: -1, distance: 0 },
            { id: 'shaft', label: 'Output shaft', kind: 'rectangle', x: 72, y: 48, size: 8, color: 'green', motion: 'pulse', direction: 1, distance: 0 },
          ]),
        ],
      },
    }),
  }));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
  }
  await page.getByRole('group', { name: 'Workspace selector' }).getByRole('button', { name: 'Student' }).click();
  await page.getByRole('navigation', { name: 'Student learning tools' }).getByRole('button', { name: 'Animations' }).click();
  await page.getByLabel('CONCEPT OR TOPIC').fill('How gears transfer rotational motion');
  await page.getByRole('button', { name: 'Generate Animation' }).click();
  await expect(page.getByLabel(/Educational animation scene: Transfer motion/)).toBeVisible();
  await expect(page.getByText(/SCENE 1 NARRATION/)).toBeVisible();
  const downloadWait = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export full WebM' }).click();
  const download = await downloadWait;
  expect(download.suggestedFilename()).toMatch(/\.webm$/);
});
