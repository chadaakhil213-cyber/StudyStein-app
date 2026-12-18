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

test('teacher can interact with concept map, animation preview, quiz, and lesson edit', async ({ page }) => {
  const mockLesson = {
    title: 'How Photosynthesis Works',
    overview: 'Plants convert sunlight, water, and carbon dioxide into glucose and oxygen.',
    keyConcepts: [
      { term: 'Chlorophyll', explanation: 'Green pigment in chloroplasts that absorbs light energy.', source: 'Biology Ch. 4' },
      { term: 'Stomata', explanation: 'Tiny leaf pores that exchange carbon dioxide and oxygen.' },
      { term: 'Glucose', explanation: 'Sugar produced as chemical energy for the plant.' },
    ],
    slides: [
      { title: 'Light Absorption', bullets: ['Sunlight hits chlorophyll in leaves', 'Energy splits water molecules'], visual: 'Sun -> Leaf', speakerNotes: 'Ask students why leaves look green.' },
      { title: 'Carbon Fixation', bullets: ['Carbon dioxide enters through stomata', 'Calvin cycle builds glucose'], visual: 'CO2 -> Glucose' },
      { title: 'Oxygen Release', bullets: ['Oxygen exits through stomata', 'Supports respiration on Earth'], visual: 'O2 Release' },
    ],
    scenes: [
      { title: 'Sunlight Arrives', narration: 'Photons strike chlorophyll molecules inside the leaf.', visual: 'Golden rays illuminating a green chloroplast' },
      { title: 'Sugar Factory', narration: 'Water and carbon dioxide combine to form glucose.', visual: 'Molecular diagram showing H2O + CO2 -> C6H12O6' },
    ],
    quiz: [
      {
        question: 'Which pigment captures light energy in plants?',
        choices: ['Hemoglobin', 'Chlorophyll', 'Melanin'],
        answerIndex: 1,
        explanation: 'Chlorophyll absorbs red and blue light inside chloroplasts.',
      },
    ],
    sources: [{ label: 'Biology Ch. 4', page: 12 }],
  };

  await page.route('**/api/generate', async (route) => {
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        project: { id: '11111111-1111-4111-8111-111111111111', title: mockLesson.title, grade: '9', subject: 'Science', status: 'ready', updatedAt: new Date().toISOString() },
        lesson: mockLesson,
        provider: 'gemini',
        materials: [],
        exports: [{ id: '22222222-2222-4222-8222-222222222222', fileName: 'photosynthesis.pptx', format: 'pptx', status: 'complete', bytes: 20480, downloadUrl: '/api/exports/22222222-2222-4222-8222-222222222222/download' }],
      }),
    });
  });

  await page.route('**/api/projects/11111111-1111-4111-8111-111111111111/lesson', async (route) => {
    const body = route.request().postDataJSON() as { lesson: typeof mockLesson };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, lesson: body.lesson }),
    });
  });

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('TOPIC').fill('How Photosynthesis Works');
  await page.getByRole('button', { name: /Generate lesson/ }).click();

  await expect(page.getByRole('heading', { name: 'How Photosynthesis Works' })).toBeVisible();

  // Interactive Concept Map & Slide Flow
  await page.getByRole('button', { name: 'Inspect concept: Stomata' }).click();
  await expect(page.getByText('Tiny leaf pores that exchange carbon dioxide and oxygen.')).toBeVisible();
  await page.getByRole('tab', { name: 'Slide flow' }).click();
  await page.getByRole('button', { name: /02.*Carbon Fixation/ }).click();
  await expect(page.getByText('SLIDE 2 / 3')).toBeVisible();

  // Animation Preview Player
  await expect(page.getByText('Scene 1 of 2')).toBeVisible();
  await page.getByRole('button', { name: 'Next scene' }).click();
  await expect(page.getByText('Scene 2 of 2')).toBeVisible();
  await expect(page.getByText('Sugar Factory')).toBeVisible();
  await page.getByRole('button', { name: /Playback speed/ }).click();
  await expect(page.getByRole('button', { name: /Playback speed 1.5x/ })).toBeVisible();

  // Interactive Knowledge Check
  await page.getByRole('button', { name: /B\s*Chlorophyll/ }).click();
  await expect(page.getByText('1/1 correct')).toBeVisible();
  await expect(page.getByText(/Chlorophyll absorbs red and blue light/)).toBeVisible();

  // Edit Tab
  await page.getByRole('tab', { name: 'Edit' }).click();
  await page.getByLabel('LESSON TITLE').fill('Photosynthesis Essentials');
  await page.getByRole('button', { name: 'Save lesson edits' }).click();
  await expect(page.getByText('Lesson edits saved.')).toBeVisible();
});
