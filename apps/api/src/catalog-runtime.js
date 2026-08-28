const fs = require('node:fs');
const path = require('node:path');
const { createCatalogSync } = require('./catalog-sync');
const { createCatalogStore } = require('./catalog-store');
const { findQuery } = require('./queries');
const { withDatabase, query } = require('./firebird');

function createCatalogRuntime(config, databaseRegistry) {
  const settings = config.catalogSync || {};
  let engine;
  let setupError = null;
  if (settings.enabled) {
    try {
      let fileEnv = {};
      if (settings.envFile) {
        const file = path.resolve(__dirname, '..', settings.envFile);
        fileEnv = Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
          .map(line => line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/))
          .filter(Boolean).map(([, key, value]) => [key, value.replace(/^(['"])(.*)\1$/, '$2')]));
      }
      const env = { ...fileEnv, ...process.env };
      const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
      const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY
        || env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
      if (!url || !key) throw new Error('Configure SUPABASE_URL e uma chave Supabase no ambiente da API.');
      const aliases = settings.databaseAliases || ['dss', 'br'];
      if (!Array.isArray(aliases) || !aliases.length || new Set(aliases).size !== aliases.length
        || aliases.some(alias => !['dss', 'br'].includes(alias))) throw new Error('Aliases de catalogSync invalidos.');
      for (const alias of aliases) databaseRegistry.getDatabaseConfig(alias);
      const intervalMs = settings.intervalMs ?? 300000;
      if (!Number.isInteger(intervalMs) || intervalMs < 60000) throw new Error('Intervalo minimo: 60000 ms.');
      const timeZone = settings.timeZone || 'America/Cuiaba';
      new Intl.DateTimeFormat('en-US', { timeZone }).format();
      engine = createCatalogSync({
        store: createCatalogStore({ url, key }), aliases, intervalMs, timeZone,
        readSource: async (alias, route, since) => {
          const definition = findQuery(route);
          if (!definition) throw new Error(`Consulta nao encontrada: ${route}`);
          const sql = since ? `${definition.sql}\nAND ${definition.updatedAtColumn} >= CAST(? AS DATE)` : definition.sql;
          return withDatabase(databaseRegistry.getDatabaseConfig(alias),
            database => query(database, sql, since ? [since] : []));
        }
      });
    } catch (error) {
      setupError = error.message;
      console.error('[catalog-sync] Nao iniciado:', setupError);
    }
  }
  return {
    start() { if (engine) engine.start(); },
    status() { return engine ? engine.status() : { enabled: false, configured: !!settings.enabled, error: setupError }; },
    async sync(alias, route, options) {
      if (!engine) throw Object.assign(new Error(setupError || 'Sincronizacao central desativada na API.'), { statusCode: 503 });
      return engine.sync(alias, route, options);
    }
  };
}

module.exports = { createCatalogRuntime };
