const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../src/server.js'), 'utf8');

function startup() {
  const server = new EventEmitter();
  const started = [];
  const errors = [];
  const processState = {};
  let onListening;
  const app = {
    use() {}, get() {}, post() {},
    listen(port, callback) {
      assert.equal(port, 3000);
      onListening = callback;
      return server;
    }
  };
  const express = Object.assign(() => app, { json() {} });
  const config = { server: { port: 3000 }, firebird: { defaultDatabase: 'dss' } };
  const dependencies = {
    cors: () => {}, express,
    './config': { configPath: 'config.json', readConfig: () => config },
    './firebird': { createDatabaseRegistry: () => ({}) },
    './queries': {},
    './pedido-textos': {},
    './scheduler': { startScheduler: () => started.push('scheduler') },
    './catalog-runtime': {
      createCatalogRuntime: () => ({ start: () => started.push('catalog') })
    }
  };
  vm.runInNewContext(source, {
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    console: { log() {}, error: (...args) => errors.push(args.join(' ')) },
    process: processState
  });
  return { server, started, errors, processState, listen: () => onListening() };
}

test('background jobs start only after the HTTP port opens', () => {
  const api = startup();
  assert.deepEqual(api.started, []);
  api.listen();
  assert.deepEqual(api.started, ['catalog', 'scheduler']);
  assert.deepEqual(api.errors, []);
  assert.equal(api.processState.exitCode, undefined);
});

test('occupied port gives actionable instructions without starting background jobs', () => {
  const api = startup();
  api.server.emit('error', Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' }));
  assert.deepEqual(api.started, []);
  assert.equal(api.processState.exitCode, 1);
  assert.match(api.errors.join('\n'), /porta 3000 ja esta em uso/);
  assert.match(api.errors.join('\n'), /http:\/\/localhost:3000\/health/);
  assert.match(api.errors.join('\n'), /Ctrl\+C/);
});

test('other listen failures report the error and leave background jobs stopped', () => {
  const api = startup();
  api.server.emit('error', Object.assign(new Error('permission denied'), { code: 'EACCES' }));
  assert.deepEqual(api.started, []);
  assert.equal(api.processState.exitCode, 1);
  assert.match(api.errors.join('\n'), /permission denied/);
});
