import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const serverEntry = path.join(root, 'dist', 'server', 'index.js');
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'studystein-render-smoke-'));
const emptyEnvFile = path.join(tempDir, 'empty.env');
await fs.writeFile(emptyEnvFile, '', 'utf8');
const children = new Set();

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
function start(env) {
  const child = spawn(process.execPath, [serverEntry], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.stdoutText = '';
  child.stderrText = '';
  child.stdout.on('data', chunk => { child.stdoutText += chunk.toString(); });
  child.stderr.on('data', chunk => { child.stderrText += chunk.toString(); });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}
async function exitWithin(child, ms) {
  if (child.exitCode !== null) return child.exitCode;
  return Promise.race([once(child, 'exit').then(([code]) => code), new Promise(resolve => setTimeout(() => resolve(null), ms))]);
}
async function stop(child) {
  if (!child || child.exitCode !== null) return;
  const exited = once(child, 'exit').catch(() => undefined);
  child.kill();
  await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 5000))]);
}
function baseEnv(port) {
  return {
    ...process.env,
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    DOTENV_CONFIG_PATH: emptyEnvFile,
    DATABASE_PATH: path.join(tempDir, `db-${port}`, 'studystein.sqlite'),
    UPLOAD_DIR: path.join(tempDir, `uploads-${port}`),
    EXPORT_DIR: path.join(tempDir, `exports-${port}`),
  };
}

try {
  const missingEnv = baseEnv(await freePort());
  // Empty (rather than absent) prevents dotenv from loading a local .env password.
  missingEnv.APP_ACCESS_PASSWORD = '';
  const missingPasswordServer = start(missingEnv);
  const missingPasswordExit = await exitWithin(missingPasswordServer, 10_000);
  if (missingPasswordExit === null) {
    await stop(missingPasswordServer);
    throw new Error('Production server did not fail closed when APP_ACCESS_PASSWORD was missing.');
  }
  assert.notEqual(missingPasswordExit, 0, 'production server must reject a missing access password');
  assert.match(missingPasswordServer.stderrText, /APP_ACCESS_PASSWORD must be set/i);

  const user = 'render-smoke';
  const password = 'render-smoke-password-at-least-16-chars';
  const port = await freePort();
  const child = start({ ...baseEnv(port), APP_ACCESS_USER: user, APP_ACCESS_PASSWORD: password });
  const origin = `http://127.0.0.1:${port}`;
  try {
    let health;
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`Production server exited: ${child.stderrText}`);
      try {
        health = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1000) });
        if (health.ok) break;
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert.equal(health?.status, 200, 'health endpoint must be reachable without credentials');
    assert.equal((await health.json()).ok, true);

    const unauthenticatedPage = await fetch(`${origin}/`);
    assert.equal(unauthenticatedPage.status, 401, 'UI must require Basic Auth');
    assert.match(unauthenticatedPage.headers.get('www-authenticate') || '', /^Basic/);
    assert.equal((await fetch(`${origin}/api/status`)).status, 401, 'API must require Basic Auth');

    const authorization = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
    const page = await fetch(`${origin}/`, { headers: { authorization } });
    assert.equal(page.status, 200, 'authenticated UI must be served');
    assert.match(await page.text(), /StudyStein/i);
    const status = await fetch(`${origin}/api/status`, { headers: { authorization } });
    assert.equal(status.status, 200);
    assert.equal((await status.json()).local.localOnly, false, 'production status must not claim local-only mode');
    console.log('PASS: production startup guard, public health check, protected UI/API, and hosted-mode status');
  } finally {
    await stop(child);
  }
} finally {
  for (const child of children) await stop(child);
  await fs.rm(tempDir, { recursive: true, force: true });
}
