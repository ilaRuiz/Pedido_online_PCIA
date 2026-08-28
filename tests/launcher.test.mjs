import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { assertPortAvailable, launch, loadSettings, projectRoot } from '../scripts/run.mjs';

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, resolve);
  });
  return { port: server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}

async function readWhenReady(url) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try { return await fetch(url, { signal: AbortSignal.timeout(500) }); }
    catch { await delay(100); }
  }
  throw new Error(`Servidor nao ficou pronto: ${url}`);
}

function createFixture(apiPort) {
  const directory = path.join(projectRoot, '.verification');
  mkdirSync(directory, { recursive: true });
  const root = mkdtempSync(path.join(directory, 'launcher-'));
  mkdirSync(path.join(root, 'apps/api/src'), { recursive: true });
  mkdirSync(path.join(root, 'apps/web/.output/server'), { recursive: true });
  mkdirSync(path.join(root, 'apps/web/node_modules/vite/bin'), { recursive: true });
  writeFileSync(path.join(root, 'apps/api/package.json'), '{"type":"commonjs"}\n');
  // Exercise the real copied Express API, but forbid database/network side effects.
  const configModule = path.join(projectRoot, 'apps/api/src/config.js');
  const serverModule = path.join(projectRoot, 'apps/api/src/server.js');
  writeFileSync(path.join(root, 'apps/api/src/server.js'), `
    const Module = require('node:module');
    const originalLoad = Module._load;
    const original = require(${JSON.stringify(configModule)});
    const config = original.readConfig();
    config.server.port = ${apiPort};
    config.schedulers = [];
    config.scheduler = { enabled: false };
    config.catalogSync = { enabled: false };
    global.fetch = () => { throw new Error('Rede externa proibida neste teste'); };
    Module._load = function(request, parent, isMain) {
      if (request === 'node-firebird') return {
        attach() { throw new Error('Firebird proibido neste teste'); }
      };
      if (Module._resolveFilename(request, parent) === ${JSON.stringify(configModule)}) {
        return { ...original, readConfig: () => config };
      }
      return originalLoad.call(this, request, parent, isMain);
    };
    require(${JSON.stringify(serverModule)});
  `);
  const webSource = `
    import http from 'node:http';
    http.createServer((request, response) => {
      response.setHeader('Content-Type', 'text/html');
      response.end('<html><body>Fixture do inicializador</body></html>');
    }).listen(Number(process.env.PORT), process.env.HOST);
  `;
  writeFileSync(path.join(root, 'apps/web/.output/server/index.mjs'), webSource);
  writeFileSync(path.join(root, 'apps/web/node_modules/vite/bin/vite.js'), webSource);
  return root;
}

test('a configuracao unificada usa arquivos locais e o env da copia do site', () => {
  const settings = loadSettings();
  assert.equal(settings.root, projectRoot);
  assert.notEqual(settings.apiPort, settings.webPort);
  assert.throws(() => loadSettings(projectRoot, 'invalid'), /Use dev/);
});

test('porta ocupada impede a inicializacao sem encerrar o processo existente', async () => {
  const occupied = await reservePort();
  try {
    await assert.rejects(assertPortAvailable(occupied.port), /ja esta em uso/);
    await assert.rejects(launch({ apiPort: occupied.port }), /Nenhum processo existente foi encerrado/);
    await assert.rejects(assertPortAvailable(occupied.port), /ja esta em uso/);
  } finally { await occupied.close(); }
});

for (const stopByFailure of [false, true]) {
  test(stopByFailure
    ? 'falha de um componente encerra tambem o outro'
    : 'inicia API real isolada e site juntos, e encerra ambos', { timeout: 30000 }, async () => {
    const api = await reservePort();
    const web = await reservePort();
    const root = createFixture(api.port);
    await api.close();
    await web.close();
    const running = await launch({ root, mode: stopByFailure ? 'start' : 'dev', apiPort: api.port, webPort: web.port, webHost: '127.0.0.1' }, { stdio: 'ignore' });
    try {
      const health = await (await readWhenReady(`http://127.0.0.1:${api.port}/health`)).json();
      assert.equal(health.status, 'ok');
      const status = await (await fetch(`http://127.0.0.1:${api.port}/sync/catalog`)).json();
      assert.equal(status.enabled, false);
      const databases = await (await fetch(`http://127.0.0.1:${api.port}/api/databases`)).json();
      assert.deepEqual(databases.map(database => database.alias), ['dss', 'br']);
      const page = await readWhenReady(`http://127.0.0.1:${web.port}/login`);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /Fixture do inicializador/);
      if (stopByFailure) running.children[0].kill();
      else await running.stop();
      assert.equal(await running.done, stopByFailure ? 1 : 0);
      await assertPortAvailable(api.port);
      await assertPortAvailable(web.port);
    } finally { await running.stop(); }
  });
}
