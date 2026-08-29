const { execute, withDatabase } = require('./firebird');

function startScheduler(config, databaseRegistry) {
  const schedulers = config.schedulers || (config.scheduler ? [config.scheduler] : []);
  const timers = schedulers.map((scheduler) => startSingleScheduler(scheduler, config, databaseRegistry));

  return timers.filter(Boolean);
}

function startSingleScheduler(scheduler, config, databaseRegistry) {

  if (!scheduler.enabled) {
    console.log('[scheduler] Desativado no config.json.');
    return null;
  }

  const intervalMs = Number(scheduler.intervalMs || 60000);
  const databaseAlias = scheduler.databaseAlias || config.firebird.defaultDatabase;
  // `procedureSql` permanece aceito para compatibilidade com as configuracoes
  // anteriores. Novas rotinas podem executar qualquer comando pelo campo `sql`.
  const commandSql = scheduler.sql || scheduler.procedureSql;
  const runOnStart = Boolean(scheduler.runOnStart);

  if (!commandSql) {
    console.warn('[scheduler] sql nao configurado. Timer nao iniciado.');
    return null;
  }

  let running = false;

  async function tick() {
    if (running) {
      console.warn('[scheduler] Execucao anterior ainda em andamento. Pulando ciclo.');
      return;
    }

    running = true;

    try {
      const databaseConfig = databaseRegistry.getDatabaseConfig(databaseAlias);
      await withDatabase(databaseConfig, (database) => execute(database, commandSql));
      console.log(`[scheduler] Comando executado em ${databaseAlias}: ${commandSql}`);
    } catch (error) {
      console.error(`[scheduler] Erro ao executar comando em ${databaseAlias}:`, error.message);
    } finally {
      running = false;
    }
  }

  const timer = setInterval(tick, intervalMs);
  if (runOnStart) {
    tick();
  }

  console.log(`[scheduler] Iniciado a cada ${intervalMs}ms no banco ${databaseAlias}.`);
  return timer;
}

module.exports = {
  startScheduler
};
