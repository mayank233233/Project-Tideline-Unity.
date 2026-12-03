import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const port = 18080 + Math.floor(Math.random() * 1000);
const baseUrl = `http://127.0.0.1:${port}`;
let server;

test('static server responds with the game and a health endpoint', async t => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  server.stderr.on('data', chunk => { stderr += chunk.toString(); });
  t.after(async () => {
    if (!server) return;
    if (server.exitCode !== null || server.signalCode !== null) return;
    await new Promise(resolve => {
      const forceTimer = setTimeout(() => server.kill('SIGKILL'), 700);
      forceTimer.unref();
      server.once('exit', () => { clearTimeout(forceTimer); resolve(); });
      server.kill('SIGTERM');
    });
  });

  let ready = false;
  for (let attempt=0; attempt<40; attempt++) {
    try {
      const response = await fetch(`${baseUrl}/healthz`, { signal: AbortSignal.timeout(400) });
      if (response.ok) { ready = true; break; }
    } catch { /* server is still starting */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(ready, true, `server did not start: ${stderr}`);

  const health = await fetch(`${baseUrl}/healthz`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).project, 'ZERO HOUR');

  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /ZERO HOUR/);

  const script = await fetch(`${baseUrl}/js/input.js`);
  assert.equal(script.status, 200);
  assert.match(await script.text(), /class InputController/);

  const materials = await fetch(`${baseUrl}/js/materials.js`);
  assert.equal(materials.status, 200);
  assert.match(await materials.text(), /createMaterialLibrary/);

  const geometry = await fetch(`${baseUrl}/js/geometry.js`);
  assert.equal(geometry.status, 200);
  assert.match(await geometry.text(), /batchCubeInstances/);

  const missing = await fetch(`${baseUrl}/not-found`);
  assert.equal(missing.status, 404);

  const post = await fetch(baseUrl, { method: 'POST' });
  assert.equal(post.status, 405);

  const traversal = await fetch(`${baseUrl}/%2e%2e/server.js`);
  assert.ok([403, 404].includes(traversal.status));
});
