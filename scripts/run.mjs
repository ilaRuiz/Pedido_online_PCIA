import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));

export function loadSettings(root = projectRoot, mode = 'dev') {
  if (!['dev', 'start', 'check'].includes(mode)) throw new Error('Use dev, start ou check.');
  const readJson = file => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
  const config = readJson('pedido.config.json');
  const apiConfig = readJson('apps/api/config.json');
  const apiPort = Number(apiConfig.server?.port || 3000);
  const webPort = Number(config.web?.port || 8080);
  for (const port of [apiPort, webPort]) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta invalida na configuracao.');
  }
  if (apiPort === webPort) throw new Error('O site e a API precisam de portas diferentes.');
  const webHost = config.web?.host || '127.0.0.1';
  if (!['127.0.0.1', '0.0.0.0', 'localhost'].includes(webHost)) {
    throw new Error('web.host deve ser 127.0.0.1, localhost ou 0.0.0.0.');
  }
  const required = ['apps/api/node_modules/express/package.json', 'apps/web/node_modules/vite/bin/vite.js', 'apps/web/.env'];
  if (apiConfig.catalogSync?.enabled && apiConfig.catalogSync.envFile) {
    const envFile = path.resolve(root, 'apps/api', apiConfig.catalogSync.envFile);
    if (!existsSync(envFile)) throw new Error('Arquivo de ambiente da sincronizacao nao encontrado. Verifique catalogSync.envFile.');
  }
  if (mode === 'start') required.push('apps/web/.output/server/index.mjs');
  for (const file of required) {
    if (!existsSync(path.join(root, file))) {
      throw new Error(`Arquivo ausente: ${file}. ${file.includes('.output') ? 'Execute npm run build.' : 'Confira a configuracao e execute npm install.'}`);
    }
  }
  return { root, mode, apiPort, webPort, webHost };
}

export async function assertPortAvailable(port) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', error => reject(new Error(
      error.code === 'EADDRINUSE'
        ? `A porta ${port} ja esta em uso. Encerre manualmente a instancia anterior antes de iniciar esta copia. Nenhum processo existente foi encerrado.`
        : `Nao foi possivel verificar a porta ${port}: ${error.message}`,
    )));
    server.listen({ port, exclusive: true }, () => server.close(resolve));
  });
}

async function terminate(child) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  if (process.platform === 'win32') {
    // Only the process tree created by this launcher; never a pre-existing server.
    const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    await new Promise(resolve => { killer.once('exit', resolve); killer.once('error', () => { child.kill(); resolve(); }); });
  } else {
    child.kill('SIGTERM');
  }
  const timeout = setTimeout(() => child.kill('SIGKILL'), 3000);
  await exited;
  clearTimeout(timeout);
}

export async function launch(settings, { stdio = 'inherit' } = {}) {
  const { root, mode, apiPort, webPort, webHost } = settings;
  await assertPortAvailable(apiPort);
  await assertPortAvailable(webPort);
  if (mode === 'check') return null;
  const children = [];
  let stopping;
  let resolveDone;
  const done = new Promise(resolve => { resolveDone = resolve; });
  function stop(code = 0) {
    if (!stopping) stopping = Promise.all(children.map(terminate)).then(() => resolveDone(code));
    return stopping;
  }
  function start(label, cwd, args, env = {}) {
    const child = spawn(process.execPath, args, {
      cwd: path.join(root, cwd), env: { ...process.env, ...env }, stdio, windowsHide: true,
    });
    children.push(child);
    child.once('error', error => {
      console.error(`[${label}] ${error.message}`);
      void stop(1);
    });
    child.once('exit', code => {
      if (!stopping) {
        console.error(`[${label}] Encerrado. Parando o projeto completo.`);
        void stop(code || 1);
      }
    });
  }
  const onSignal = () => void stop(0);
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  done.then(() => {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  });
  start('WEB', 'apps/web', mode === 'start'
    ? ['--env-file-if-exists=.env', '.output/server/index.mjs']
    : ['--env-file-if-exists=.env', 'node_modules/vite/bin/vite.js', 'dev', '--host', webHost, '--port', String(webPort), '--strictPort'],
  { PORT: String(webPort), HOST: webHost, NITRO_PORT: String(webPort), NITRO_HOST: webHost });
  start('API', 'apps/api', mode === 'dev' ? ['--watch', 'src/server.js'] : ['src/server.js']);
  return { children, done, stop };
}

async function main() {
  const mode = process.argv[2] || 'dev';
  const settings = loadSettings(projectRoot, mode);
  const running = await launch(settings);
  if (!running) {
    console.log('Configuracao local, dependencias e portas OK. Nenhum servidor ou sincronizador foi iniciado.');
    return;
  }
  console.log(`Pedido Online iniciando. Site: http://localhost:${settings.webPort} | API: http://localhost:${settings.apiPort}`);
  console.log('Ctrl+C encerra os dois componentes. As rotinas de banco da API continuam ativas conforme config.json.');
  process.exitCode = await running.done;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
