import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { db, createDraftProject, nowIso } from '../dist/server/db.js';
import { writeExport } from '../dist/server/exports.js';
import { LessonSchema } from '../dist/server/types.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const baseUrl = new URL(process.env.STUDYSTEIN_BASE_URL || 'http://127.0.0.1:3001');
const loopback = ['127.0.0.1', 'localhost', '::1'].includes(baseUrl.hostname);
if (baseUrl.protocol !== 'http:' || !loopback) {
  throw new Error('The production download smoke test only runs against an HTTP loopback StudyStein instance.');
}
const origin = baseUrl.origin.replace(/\/$/, '');
const port = baseUrl.port || '3001';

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

let server;
let projectId;
let exported;
async function isHealthy() {
  try {
    const response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1500) });
    if (!response.ok) return false;
    const data = await response.json();
    return data?.ok === true;
  } catch {
    return false;
  }
}
async function stopOwnedServer() {
  if (!server || server.exitCode !== null) return;
  const exited = once(server, 'exit').catch(() => undefined);
  server.kill();
  await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 5000))]);
}

try {
  if (!(await isHealthy())) {
    const serverEntry = path.resolve(here, '../dist/server/index.js');
    server = spawn(process.execPath, [serverEntry], {
      cwd: path.resolve(here, '..'),
      env: { ...process.env, PORT: port },
      stdio: 'ignore',
      windowsHide: true,
    });
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (server.exitCode !== null) throw new Error(`StudyStein server exited during startup (${server.exitCode}).`);
      if (await isHealthy()) break;
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    assert.equal(await isHealthy(), true, `StudyStein API did not become healthy at ${origin}`);
  }

  projectId = createDraftProject(lesson.title);
  db.prepare('UPDATE projects SET lesson_json=?,status=?,updated_at=? WHERE id=?')
    .run(JSON.stringify(lesson), 'ready', nowIso(), projectId);
  exported = await writeExport('pptx', lesson, projectId);
  const response = await fetch(`${origin}/api/exports/${exported.id}/download`);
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
  if (projectId) db.prepare('DELETE FROM projects WHERE id=?').run(projectId);
  db.close();
  await stopOwnedServer();
}
