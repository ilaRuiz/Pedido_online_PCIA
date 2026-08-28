const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

const ROUTES = ['parceiros', 'estoque'];
const keyFor = (alias, route) => `/api/${route}::filial:${alias}`;

function dateInZone(value, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(value));
  const get = type => parts.find(part => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function validateDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)
      || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw Object.assign(new Error('Data invalida; use AAAA-MM-DD.'), { statusCode: 400 });
  }
  return value;
}

function mergeRecords(previous, incoming, route) {
  const keyOf = row => {
    const value = (...names) => names.map(name => row[name]).find(item => item != null);
    const id = route === 'estoque'
      ? value('CODPRODUTO', 'codproduto', 'ID_PRODUTO', 'id_produto')
      : value('PARCEIRO', 'parceiro', 'ID_PARCEIRO', 'id_parceiro', 'CODIGO', 'codigo', 'id');
    if (id == null) throw new Error(`Registro de ${route} sem identificador.`);
    const classification = value('CODPRODUTO_CLAS', 'codproduto_clas', 'COD_PRODUTO_CLAS', 'cod_produto_clas');
    return route === 'estoque' ? `${id}::${classification ?? ''}` : String(id);
  };
  const records = new Map();
  for (const row of [...previous, ...incoming]) records.set(keyOf(row), row);
  return [...records.values()];
}

function createCatalogSync({ store, readSource, aliases = ['dss', 'br'], intervalMs = 300000,
  timeZone = 'America/Cuiaba', now = () => new Date(), logger = console,
  schedule = setInterval, unschedule = clearInterval }) {
  const active = new Set();
  const targets = {};
  let timer;
  let cycleRunning = false;
  let lastCycleStartedAt = null;
  let lastCycleFinishedAt = null;
  let nextRunAt = null;

  async function sync(alias, route, options = {}) {
    if (!aliases.includes(alias) || !ROUTES.includes(route)) {
      throw Object.assign(new Error('Banco ou cadastro nao permitido para sincronizacao.'), { statusCode: 400 });
    }
    if (options.data != null) validateDate(options.data);
    if (options.full != null && typeof options.full !== 'boolean') {
      throw Object.assign(new Error('full deve ser booleano.'), { statusCode: 400 });
    }
    const key = keyFor(alias, route);
    if (active.has(key)) {
      throw Object.assign(new Error('Este cadastro ja esta sendo sincronizado pela API. Aguarde a conclusao.'), { statusCode: 409 });
    }
    active.add(key);
    const startedAt = now().toISOString();
    let previous = null;
    let published = false;
    targets[key] = { ...targets[key], running: true, started_at: startedAt };
    try {
      previous = await store.readSnapshot(key);
      // Stock is reconciled every cycle: an absent/baixado product must be removed
      // even when its source update timestamp was not changed by the ERP.
      const full = route === 'estoque' || options.full || !previous
        || !previous.meta.full_sync_at
        || dateInZone(previous.meta.full_sync_at, timeZone) < dateInZone(startedAt, timeZone);
      const checkpoint = previous?.meta.last_sync_at;
      let since = full ? undefined : checkpoint ? dateInZone(checkpoint, timeZone) : undefined;
      // A manual date can widen, but never skip a pending period or advance past a gap.
      if (!full && options.data && since) since = options.data < since ? options.data : since;
      const incoming = await readSource(alias, route, since);
      if (!Array.isArray(incoming)) throw new Error('A consulta nao retornou uma lista de registros.');
      const records = mergeRecords(full ? [] : previous.records, incoming, route);
      // JSONB reorders object keys; dates must also compare as their persisted JSON values.
      const changed = !previous || !isDeepStrictEqual(JSON.parse(JSON.stringify(records)), previous.records);
      const meta = {
        snapshot: changed ? randomUUID() : previous.meta.snapshot,
        chunks: changed ? Math.ceil(records.length / 500) : previous.meta.chunks,
        record_count: records.length,
        // Save the query START, not its end: changes during a long load are replayed.
        last_sync_at: startedAt,
        full_sync_at: full ? startedAt : previous.meta.full_sync_at,
        completed_at: now().toISOString(),
        source: 'api-central'
      };
      if (changed) await store.stageSnapshot(key, meta, records);
      meta.completed_at = now().toISOString();
      await store.publishSnapshot(key, meta);
      published = true;
      const state = { rota: key, last_sync_at: meta.completed_at, record_count: records.length,
        last_ok: true, last_error: null };
      targets[key] = { ...state, running: false, since: since ?? null, full, source: 'api-central' };
      // Diagnostic mirrors must not invalidate an already published snapshot.
      await store.writeState(state).catch(error => logger.error('[catalog-sync] Estado:', error.message));
      await writeLog(true, null);
      // Keep the preceding snapshot for in-flight readers; clean abandoned/old generations.
      await store.cleanup(key, meta.snapshot, previous?.meta.snapshot)
        .catch(error => logger.error('[catalog-sync] Limpeza:', error.message));
      logger.log(`[catalog-sync] ${alias}/${route}: ${incoming.length} recebidos, ${records.length} em cache.`);
      return { incoming: incoming.length, total: records.length, state };
    } catch (error) {
      if (!published) {
        const state = { rota: key, last_sync_at: previous?.meta.completed_at ?? null,
          record_count: previous?.records.length ?? 0, last_ok: false, last_error: error.message };
        targets[key] = { ...state, running: false, source: 'api-central' };
        await store.writeState(state).catch(failure => logger.error('[catalog-sync] Estado:', failure.message));
        await writeLog(false, error.message);
      }
      throw error;
    } finally {
      active.delete(key);
      if (targets[key]) targets[key].running = false;
    }

    async function writeLog(ok, errorMessage) {
      await store.writeLog({ operador: 'api:catalog-sync', rota: `/api/${alias}/${route}`,
        method: 'SYNC', ok, status_code: ok ? 200 : null,
        duration_ms: now().getTime() - Date.parse(startedAt), error_message: errorMessage,
        payload: { source: 'api-central', trigger: options.trigger || 'manual' } })
        .catch(error => logger.error('[catalog-sync] Log:', error.message));
    }
  }

  async function runCycle() {
    if (cycleRunning) return;
    cycleRunning = true;
    lastCycleStartedAt = now().toISOString();
    try {
      for (const alias of aliases) {
        for (const route of ROUTES) {
          if (active.has(keyFor(alias, route))) continue;
          try { await sync(alias, route, { trigger: 'automatic' }); }
          catch (error) { logger.error(`[catalog-sync] ${alias}/${route}:`, error.message); }
        }
      }
    } finally {
      cycleRunning = false;
      lastCycleFinishedAt = now().toISOString();
    }
  }

  function start() {
    if (timer !== undefined) return;
    nextRunAt = new Date(now().getTime() + intervalMs).toISOString();
    timer = schedule(() => {
      nextRunAt = new Date(now().getTime() + intervalMs).toISOString();
      void runCycle();
    }, intervalMs);
    void runCycle();
  }

  return { sync, runCycle, start,
    stop() { if (timer !== undefined) unschedule(timer); timer = undefined; nextRunAt = null; },
    status: () => ({ enabled: true, intervalMs, running: cycleRunning || active.size > 0,
      lastCycleStartedAt, lastCycleFinishedAt, nextRunAt, targets: { ...targets } }) };
}

module.exports = { createCatalogSync, mergeRecords, dateInZone, validateDate };
