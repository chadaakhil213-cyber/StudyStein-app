import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import JSZip from 'jszip';
import { app } from '../dist/server/app.js';
import { db, createDraftProject, nowIso } from '../dist/server/db.js';
import { writeExport } from '../dist/server/exports.js';
import { LessonSchema } from '../dist/server/types.js';

const lesson = LessonSchema.parse({
  title: 'Download verification lesson',
  overview: 'A small local fixture used to validate the production export route.',
  keyConcepts: [{ term: 'Verification', explanation: 'Check that a real file downloads and opens as a PPTX archive.' }],
  slides: [
    { title: 'Prepare the file', bullets: ['Build a valid lesson', 'Generate a real PowerPoint'] },
    { title: 'Download the file', bullets: ['Request the opaque export ID', 'Receive the stored bytes'] },
    { title: 'Inspect the package', bullets: ['Open the ZIP container', 'Check for the expected slide'] },
  ],
  scenes: [
    { title: 'File preparation', narration: 'Create the local lesson fixture.', visual: 'Lesson fixture' },
    { title: 'File check', narration: 'Validate the downloaded PowerPoint archive.', visual: 'PPTX archive' },
  ],
  quiz: [{ question: 'What is checked?', choices: ['The PPTX package', 'A fake link'], answerIndex: 0, explanation: 'The route returns a real PPTX archive.' }],
  sources: [],
});

const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const addr = server.address();
const baseUrl = `http://127.0.0.1:${addr.port}`;

const projectId = createDraftProject(lesson.title);
let exported;
try {
  db.prepare('UPDATE projects SET lesson_json=?,status=?,updated_at=? WHERE id=?')
    .run(JSON.stringify(lesson), 'ready', nowIso(), projectId);
  exported = await writeExport('pptx', lesson, projectId);
  const response = await fetch(`${baseUrl}/api/exports/${exported.id}/download`);
  assert.equal(response.status, 200, 'download endpoint should return HTTP 200');
  assert.match(response.headers.get('content-type') || '', /presentationml\.presentation/);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.subarray(0, 2).toString(), 'PK', 'download should be a ZIP-based Office document');
  const archive = await JSZip.loadAsync(bytes);
  const slide = await archive.file('ppt/slides/slide1.xml')?.async('string');
  assert.ok(slide?.includes(lesson.title), 'downloaded slide should contain the fixture lesson title');
  console.log(`PASS: downloaded and validated ${exported.fileName} (${bytes.length} bytes)`);
} finally {
  if (exported?.path) await fs.rm(exported.path, { force: true });
  db.prepare('DELETE FROM projects WHERE id=?').run(projectId);
  db.close();
  await new Promise((resolve) => server.close(resolve));
}
