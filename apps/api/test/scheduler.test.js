const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/scheduler.js'), 'utf8');

function loadScheduler() {
  const scheduled = [];
  const executions = [];
  const module = { exports: {} };

  vm.runInNewContext(source, {
    module,
    exports: module.exports,
    require(name) {
      assert.equal(name, './firebird');
      return {
        execute: async (_database, sql) => executions.push(sql),
        withDatabase: async (databaseConfig, callback) => callback(databaseConfig)
      };
    },
    setInterval(callback, intervalMs) {
      scheduled.push({ callback, intervalMs });
      return scheduled.length;
    },
    console: { log() {}, warn() {}, error() {} }
  });

  return { ...module.exports, scheduled, executions };
}

test('executa SQL generico nos dois bancos no intervalo configurado', async () => {
  const scheduler = loadScheduler();
  const sql = "UPDATE OPERACOES SET IDN_ENTREGA_FUTURA = 'S' WHERE CODOPER = 101";
  const config = {
    firebird: { defaultDatabase: 'dss' },
    schedulers: ['dss', 'br'].map(databaseAlias => ({
      enabled: true, databaseAlias, intervalMs: 600000, runOnStart: false, sql
    }))
  };
  const requestedAliases = [];
  const registry = {
    getDatabaseConfig(alias) {
      requestedAliases.push(alias);
      return { alias };
    }
  };

  const timers = scheduler.startScheduler(config, registry);
  assert.equal(timers.length, 2);
  assert.deepEqual(scheduler.scheduled.map(item => item.intervalMs), [600000, 600000]);

  await scheduler.scheduled[0].callback();
  await scheduler.scheduled[1].callback();

  assert.deepEqual(requestedAliases, ['dss', 'br']);
  assert.deepEqual(scheduler.executions, [sql, sql]);
});

test('continua aceitando procedureSql das rotinas existentes', async () => {
  const scheduler = loadScheduler();
  const procedureSql = 'EXECUTE PROCEDURE X_PROCESSA_ESTOQUE_PENDENTE(50)';
  const config = {
    firebird: { defaultDatabase: 'dss' },
    schedulers: [{ enabled: true, intervalMs: 60000, procedureSql }]
  };

  scheduler.startScheduler(config, { getDatabaseConfig: alias => ({ alias }) });
  await scheduler.scheduled[0].callback();

  assert.deepEqual(scheduler.executions, [procedureSql]);
});
