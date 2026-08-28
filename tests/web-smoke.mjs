// HTTP smoke tests: no browser JS, real credentials, live API or database writes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { loadSettings, projectRoot } from '../scripts/run.mjs';

mkdirSync(path.join(projectRoot, '.verification'), { recursive: true });
const preload = path.join(projectRoot, '.verification/deny-fetch.mjs');
const webHost = loadSettings().webHost;
writeFileSync(preload, `globalThis.fetch = () => Promise.reject(new Error('Fetch externo proibido no teste HTTP'));\n`);

for (const mode of ['dev', 'start']) {
  test(`site real responde /login e arquivos estaticos em ${mode}`, { timeout: 60000 }, async () => {
    const reserved = net.createServer();
    await new Promise(resolve => reserved.listen(0, resolve));
    const port = reserved.address().port;
    const testPassword = randomUUID();
    await new Promise(resolve => reserved.close(resolve));
    const args = mode === 'start' ? ['.output/server/index.mjs']
      : ['node_modules/vite/bin/vite.js', 'dev', '--host', webHost, '--port', String(port), '--strictPort'];
    const child = spawn(process.execPath, ['--env-file-if-exists=.env', '--import', pathToFileURL(preload).href, ...args], {
      cwd: path.join(projectRoot, 'apps/web'), windowsHide: true,
      env: { ...process.env, ADM_PASSWORD: testPassword, PORT: String(port), HOST: webHost, NITRO_PORT: String(port), NITRO_HOST: webHost },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { output += data; });
    const exited = once(child, 'exit');
    try {
      const base = `http://${process.env.PEDIDO_TEST_HOST || '127.0.0.1'}:${port}`;
      let response;
      const deadline = Date.now() + 45000;
      while (Date.now() < deadline && !response) {
        if (child.exitCode !== null) assert.fail(`Servidor encerrou: ${output}`);
        try { response = await fetch(`${base}/login`, { signal: AbortSignal.timeout(20000) }); }
        catch { await delay(100); }
      }
      assert.ok(response, `Servidor nao iniciou: ${output}`);
      assert.equal(response.status, 200, output);
      const html = await response.text();
      assert.match(html, /<html/i);
      assert.doesNotMatch(html, /Something went wrong|Internal Server Error/);
      const script = html.match(/<script[^>]+src="(\/[^"]+)"/);
      assert.ok(script, 'HTML deve referenciar o JavaScript do aplicativo');
      const asset = await fetch(`${base}${script[1]}`);
      assert.equal(asset.status, 200);
      assert.match(asset.headers.get('content-type'), /javascript/);
      const manifest = await fetch(`${base}/manifest.webmanifest`);
      assert.equal(manifest.status, 200);
      assert.ok((await manifest.json()).name);
      const icon = await fetch(`${base}/icon-192.png`);
      assert.equal(icon.status, 200);
      assert.match(icon.headers.get('content-type'), /image\/png/);
      for (const [senha, status] of [[testPassword, 200], ['incorrect', 401], ['', 401]]) {
        const login = await fetch(`${base}/auth/adm`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha }),
        });
        assert.equal(login.status, status);
        assert.equal(login.headers.get('cache-control'), 'no-store');
        const payload = await login.text();
        assert.ok(!payload.includes(testPassword));
      }
      assert.ok(!html.includes(testPassword));
    } finally {
      if (child.exitCode === null) child.kill();
      await exited;
    }
  });
}
