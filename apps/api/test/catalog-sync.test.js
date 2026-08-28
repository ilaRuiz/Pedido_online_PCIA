const assert = require('node:assert/strict');
const test = require('node:test');
const { createCatalogSync, mergeRecords, dateInZone } = require('../src/catalog-sync');
const { createCatalogStore } = require('../src/catalog-store');

const KEY = '/api/parceiros::filial:dss';
const instant = '2026-08-28T14:00:00.000Z';
const logger = { log() {}, error() {} };
function fixture(options = {}) {
  const snapshots = new Map();
  const staged = new Map();
  const logs = [];
  const states = [];
  const calls = [];
  const store = {
    readSnapshot: async key => structuredClone(snapshots.get(key) || null),
    stageSnapshot: async (key, meta, records) => staged.set(meta.snapshot, structuredClone(records)),
    publishSnapshot: async (key, meta) => snapshots.set(key, {
      meta: structuredClone(meta), records: staged.get(meta.snapshot) || snapshots.get(key).records
    }),
    writeState: async state => states.push(state),
    writeLog: async log => logs.push(log),
    cleanup: async () => {}
  };
  const readSource = async (alias, route, since) => {
    calls.push({ alias, route, since });
    return route === 'parceiros' ? [{ PARCEIRO: 1 }] : [{ CODPRODUTO: 1, CODPRODUTO_CLAS: 1 }];
  };
  const deps = { store, readSource, now: () => new Date(instant), logger, ...options };
  return { store, snapshots, staged, calls, states, logs, deps, engine: createCatalogSync(deps) };
}

test('automatic cycle covers both databases and both routes without a logged-in browser', async () => {
  const f = fixture();
  await f.engine.runCycle();
  assert.deepEqual(f.calls.map(row => `${row.alias}/${row.route}`),
    ['dss/parceiros', 'dss/estoque', 'br/parceiros', 'br/estoque']);
  assert.equal(f.logs.length, 4);
  assert.ok(f.logs.every(log => log.ok && log.method === 'SYNC' && log.payload.trigger === 'automatic'));
});

test('stock reconciliation removes a newly baixado item during the same day, without an updated timestamp', async () => {
  let active = [{ CODPRODUTO: 1000091, CODPRODUTO_CLAS: 1 }, { CODPRODUTO: 8, CODPRODUTO_CLAS: 1 }];
  const f = fixture({ readSource: async (alias, route, since) => {
    assert.equal(since, undefined); return active;
  } });
  await f.engine.sync('br', 'estoque');
  active = [active[1]];
  await f.engine.sync('br', 'estoque', { data: '2026-08-28' });
  assert.deepEqual(f.snapshots.get('/api/estoque::filial:br').records, active);
  active = [{ CODPRODUTO: 1000091, CODPRODUTO_CLAS: 1 }, ...active];
  await f.engine.sync('br', 'estoque');
  assert.equal(f.snapshots.get('/api/estoque::filial:br').records.length, 2);
});

test('unchanged full stock load does not upload new chunks just because JSONB reordered keys', async () => {
  let active = [{ CODPRODUTO: 1000091, CODPRODUTO_CLAS: 1, DATA_BAIXA: null }];
  const f = fixture({ readSource: async () => active });
  await f.engine.sync('br', 'estoque');
  const before = f.snapshots.get('/api/estoque::filial:br').meta.snapshot;
  active = [{ DATA_BAIXA: null, CODPRODUTO_CLAS: 1, CODPRODUTO: 1000091 }];
  f.store.stageSnapshot = async () => assert.fail('unchanged stock should not be uploaded');
  await f.engine.sync('br', 'estoque');
  assert.equal(f.snapshots.get('/api/estoque::filial:br').meta.snapshot, before);
});

test('manual duplicates are rejected and a concurrent automatic cycle does not queue duplicate work', async () => {
  let release;
  let entered;
  const began = new Promise(resolve => { entered = resolve; });
  const block = new Promise(resolve => { release = resolve; });
  const calls = [];
  const f = fixture({ readSource: async (alias, route) => {
    calls.push(`${alias}/${route}`);
    if (alias === 'dss' && route === 'parceiros') { entered(); await block; }
    return [];
  } });
  const first = f.engine.sync('dss', 'parceiros');
  await began;
  await assert.rejects(f.engine.sync('dss', 'parceiros', { full: true }), { statusCode: 409 });
  await f.engine.runCycle();
  assert.equal(calls.filter(call => call === 'dss/parceiros').length, 1);
  release();
  await first;
  assert.equal(f.engine.status().running, false);
});

test('a failed partner route does not prevent stock or the other database from completing', async () => {
  const f = fixture({ readSource: async (alias, route) => {
    if (alias === 'dss' && route === 'parceiros') throw new Error('Firebird offline');
    return [];
  } });
  await f.engine.runCycle();
  assert.equal(f.snapshots.size, 3);
  assert.equal(f.logs.filter(log => !log.ok).length, 1);
  assert.equal(f.engine.status().targets[KEY].last_error, 'Firebird offline');
});

test('partial upload failure preserves the published records and successful checkpoint', async () => {
  const f = fixture();
  await f.engine.sync('dss', 'parceiros');
  const previous = structuredClone(f.snapshots.get(KEY));
  f.store.stageSnapshot = async () => { throw new Error('upload interrupted'); };
  f.deps.readSource = async () => [{ PARCEIRO: 2 }];
  const restarted = createCatalogSync(f.deps);
  await assert.rejects(restarted.sync('dss', 'parceiros'), /upload interrupted/);
  assert.deepEqual(f.snapshots.get(KEY), previous);
  assert.equal(f.states.at(-1).last_ok, false);
  assert.equal(f.logs.at(-1).ok, false);
});

test('restart resumes from durable checkpoint; a later manual date cannot skip pending changes', async () => {
  const f = fixture();
  await f.engine.sync('dss', 'parceiros');
  const restarted = createCatalogSync(f.deps);
  await restarted.sync('dss', 'parceiros', { data: '2026-09-01' });
  assert.equal(f.calls.at(-1).since, '2026-08-28');
  await restarted.sync('dss', 'parceiros', { data: '2026-08-20' });
  assert.equal(f.calls.at(-1).since, '2026-08-20');
});

test('after an offline period, full reconciliation catches missed changes and removes inactive records', async () => {
  const f = fixture();
  await f.engine.sync('dss', 'parceiros');
  f.deps.now = () => new Date('2026-09-01T14:00:00Z');
  f.deps.readSource = async (alias, route, since) => { assert.equal(since, undefined); return []; };
  await createCatalogSync(f.deps).sync('dss', 'parceiros');
  assert.deepEqual(f.snapshots.get(KEY).records, []);
});

test('an unchanged incremental sync advances the checkpoint without rewriting chunks', async () => {
  const f = fixture();
  await f.engine.sync('dss', 'parceiros');
  const snapshot = f.snapshots.get(KEY).meta.snapshot;
  f.store.stageSnapshot = async () => assert.fail('Unchanged data must not be rewritten');
  f.deps.now = () => new Date('2026-08-28T14:05:00Z');
  await createCatalogSync(f.deps).sync('dss', 'parceiros');
  assert.equal(f.snapshots.get(KEY).meta.snapshot, snapshot);
  assert.equal(f.snapshots.get(KEY).meta.last_sync_at, '2026-08-28T14:05:00.000Z');
});

test('a failed diagnostic mirror does not turn a published snapshot into a failed sync', async () => {
  const f = fixture();
  f.store.writeState = async () => { throw new Error('state unavailable'); };
  f.store.writeLog = async () => { throw new Error('logs unavailable'); };
  const result = await f.engine.sync('dss', 'parceiros');
  assert.equal(result.state.last_ok, true);
  assert.equal(f.snapshots.size, 1);
});

test('invalid route, date or payload cannot publish an empty replacement', async () => {
  const f = fixture({ readSource: async () => ({ error: 'not an array' }) });
  for (const [alias, route, options] of [
    ['unknown', 'parceiros', {}], ['dss', 'pedidos', {}],
    ['dss', 'parceiros', { data: '2026-02-30' }], ['dss', 'parceiros', { full: 'false' }]
  ]) await assert.rejects(f.engine.sync(alias, route, options), { statusCode: 400 });
  await assert.rejects(f.engine.sync('dss', 'parceiros'), /lista de registros/);
  assert.equal(f.snapshots.size, 0);
});

test('stock merge preserves classifications and partners use their actual identifier', () => {
  const previous = [{ CODPRODUTO: 1, CODPRODUTO_CLAS: 1, PRECO: 5 }, { CODPRODUTO: 1, CODPRODUTO_CLAS: 2, PRECO: 7 }];
  assert.deepEqual(mergeRecords(previous, [{ CODPRODUTO: 1, CODPRODUTO_CLAS: 1, PRECO: 6 }], 'estoque'),
    [{ CODPRODUTO: 1, CODPRODUTO_CLAS: 1, PRECO: 6 }, previous[1]]);
  assert.equal(mergeRecords([{ PARCEIRO: 1, CODIGO: 2 }], [{ PARCEIRO: 1, CODIGO: 3 }], 'parceiros').length, 1);
  assert.throws(() => mergeRecords([], [{}], 'parceiros'), /sem identificador/);
});

test('scheduler uses five-minute ticks, starts immediately and skips overlapping cycles', async () => {
  let callback;
  let release;
  let entered;
  let reads = 0;
  const began = new Promise(resolve => { entered = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  const f = fixture({
    readSource: async () => { reads++; entered(); await wait; return []; },
    schedule: (fn, delay) => { callback = fn; assert.equal(delay, 300000); return 7; },
    unschedule: id => assert.equal(id, 7)
  });
  f.engine.start();
  f.engine.start();
  await began;
  callback();
  await f.engine.runCycle();
  assert.equal(reads, 1);
  f.engine.stop();
  release();
  // Let the original cycle finish (all operations are local resolved promises).
  for (let i = 0; i < 100 && f.engine.status().running; i++) await Promise.resolve();
  assert.equal(reads, 4);
});

test('checkpoint uses query start across midnight and the configured timezone', async () => {
  assert.equal(dateInZone('2026-08-29T02:00:00Z', 'America/Cuiaba'), '2026-08-28');
  let current = new Date('2026-08-29T03:59:00Z');
  const f = fixture({ now: () => current, readSource: async () => {
    current = new Date('2026-08-29T04:01:00Z'); return [];
  } });
  await f.engine.sync('dss', 'parceiros');
  assert.equal(f.snapshots.get(KEY).meta.last_sync_at, '2026-08-29T03:59:00.000Z');
  assert.equal(f.snapshots.get(KEY).meta.completed_at, '2026-08-29T04:01:00.000Z');
});

test('completion time is recorded after the upload, independently of the source checkpoint', async () => {
  let current = new Date(instant);
  const f = fixture({ now: () => current });
  const originalStage = f.store.stageSnapshot;
  f.store.stageSnapshot = async (...args) => {
    await originalStage(...args);
    current = new Date('2026-08-28T14:00:45Z');
  };
  const result = await f.engine.sync('dss', 'parceiros');
  assert.equal(result.state.last_sync_at, '2026-08-28T14:00:45.000Z');
  assert.equal(f.snapshots.get(KEY).meta.last_sync_at, instant);
});

test('REST store uploads chunks before atomically publishing a pointer and validates completeness', async () => {
  const database = new Map();
  const writes = [];
  const requests = [];
  const store = createCatalogStore({ url: 'https://example.supabase.co', key: 'sb_publishable_test',
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      assert.equal(options.headers.Authorization, undefined);
      if (options.method === 'POST') {
        const body = JSON.parse(options.body);
        for (const row of Array.isArray(body) ? body : [body]) {
          writes.push(row.rota); database.set(row.rota, row);
        }
        return new Response(null, { status: 201 });
      }
      if (options.method === 'DELETE') return new Response(null, { status: 204 });
      const filter = new URL(url).searchParams.get('rota');
      const keys = filter.startsWith('eq.') ? [filter.slice(3)] : filter.slice(4, -1).split(',');
      return Response.json(keys.filter(key => database.has(key)).map(key => database.get(key)));
    }
  });
  const meta = { snapshot: '12345678-1234-1234-1234-123456789abc', chunks: 5, record_count: 2001 };
  const records = Array.from({ length: 2001 }, (_, PARCEIRO) => ({ PARCEIRO }));
  await store.stageSnapshot(KEY, meta, records);
  assert.equal(await store.readSnapshot(KEY), null);
  assert.equal(requests.filter(req => req.options.method === 'POST').length, 2);
  await store.publishSnapshot(KEY, meta);
  assert.equal(writes.at(-1), `${KEY}:central:meta`);
  assert.deepEqual((await store.readSnapshot(KEY)).records, records);
  database.delete(`${KEY}:central:${meta.snapshot}:0`);
  await assert.rejects(store.readSnapshot(KEY), /incompleto/);
  await store.cleanup(KEY, meta.snapshot, 'previous');
  const cleanup = new URL(requests.at(-1).url).searchParams;
  assert.match(cleanup.get('and'), /rota.neq.*central:meta/);
  assert.match(cleanup.get('and'), /rota.not.like.*12345678/);
  assert.match(cleanup.get('and'), /rota.not.like.*previous/);
  assert.ok(cleanup.get('updated_at').startsWith('lt.'));
});
