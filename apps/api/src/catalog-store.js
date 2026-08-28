function createCatalogStore({ url, key, fetchImpl = fetch }) {
  const base = new URL('/rest/v1/', url).href;
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;

  async function request(table, params = {}, method = 'GET', body) {
    const response = await fetchImpl(`${base}${table}?${new URLSearchParams(params)}`, {
      method, headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(45000)
    });
    if (!response.ok) {
      // Never include keys or data records in diagnostics.
      const text = await response.text();
      let message = `HTTP ${response.status}`;
      try { message = JSON.parse(text).message || message; } catch { /* non-JSON gateway failure */ }
      throw new Error(`Supabase ${table}: ${message}`);
    }
    return response.status === 204 || method !== 'GET' ? null : response.json();
  }

  const metaKey = key => `${key}:central:meta`;
  const chunkPrefix = (key, snapshot) => `${key}:central:${snapshot}:`;

  async function readSnapshot(key) {
    const rows = await request('api_cache', { select: 'data,record_count', rota: `eq.${metaKey(key)}` });
    if (!rows.length) return null;
    const meta = rows[0].data;
    if (!meta || !/^[a-f0-9-]{36}$/.test(meta.snapshot) || !Number.isInteger(meta.chunks)
      || meta.chunks < 0 || meta.chunks > 10000 || !Number.isInteger(meta.record_count)) {
      throw new Error('Metadados do cache central invalidos.');
    }
    const records = [];
    // Explicit keys avoid PostgREST's row cap and never mix generations.
    for (let index = 0; index < meta.chunks; index += 50) {
      const keys = Array.from({ length: Math.min(50, meta.chunks - index) },
        (_, offset) => `${chunkPrefix(key, meta.snapshot)}${index + offset}`);
      const chunks = await request('api_cache', { select: 'rota,data', rota: `in.(${keys.join(',')})` });
      const byKey = new Map(chunks.map(row => [row.rota, row.data]));
      for (const chunkKey of keys) {
        if (!Array.isArray(byKey.get(chunkKey))) throw new Error('Cache central incompleto; carga anterior preservada.');
        records.push(...byKey.get(chunkKey));
      }
    }
    if (records.length !== meta.record_count) throw new Error('Contagem do cache central inconsistente.');
    return { meta, records };
  }

  return {
    readSnapshot,
    async stageSnapshot(key, meta, records) {
      for (let index = 0; index < meta.chunks; index += 4) {
        const rows = Array.from({ length: Math.min(4, meta.chunks - index) }, (_, offset) => {
          const chunk = index + offset;
          const data = records.slice(chunk * 500, (chunk + 1) * 500);
          return { rota: `${chunkPrefix(key, meta.snapshot)}${chunk}`, data, record_count: data.length };
        });
        await request('api_cache', {}, 'POST', rows);
      }
    },
    publishSnapshot: (key, meta) => request('api_cache', {}, 'POST', {
      rota: metaKey(key), data: meta, record_count: meta.record_count
    }),
    writeState: state => request('sync_state', {}, 'POST', state),
    writeLog: log => request('sync_logs', {}, 'POST', log),
    async cleanup(key, current, preceding) {
      // Only delete old central chunks; legacy rows, metadata, current and previous stay intact.
      const cutoff = new Date(Date.now() - 86400000).toISOString();
      const filters = [`rota.neq.${metaKey(key)}`, `rota.not.like.${chunkPrefix(key, current)}*`];
      if (preceding) filters.push(`rota.not.like.${chunkPrefix(key, preceding)}*`);
      await request('api_cache', { rota: `like.${key}:central:*`, updated_at: `lt.${cutoff}`,
        and: `(${filters.join(',')})` }, 'DELETE');
    }
  };
}

module.exports = { createCatalogStore };
