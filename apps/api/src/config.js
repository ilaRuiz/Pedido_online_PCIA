const fs = require('fs');
const path = require('path');

const configPath = path.resolve(__dirname, '..', 'config.json');

function readConfig() {
  if (!fs.existsSync(configPath)) {
    throw new Error(`Arquivo de configuracao nao encontrado: ${configPath}`);
  }

  const rawConfig = fs.readFileSync(configPath, 'utf8');
  const config = JSON.parse(rawConfig);

  if (!config.firebird?.databases?.length) {
    throw new Error('Configure ao menos um banco em firebird.databases.');
  }

  const aliases = new Set();
  for (const database of config.firebird.databases) {
    if (!database.alias) {
      throw new Error('Todos os bancos precisam de um alias.');
    }
    if (aliases.has(database.alias)) {
      throw new Error(`Alias de banco duplicado: ${database.alias}`);
    }
    aliases.add(database.alias);
  }

  if (!aliases.has(config.firebird.defaultDatabase)) {
    throw new Error(`Banco padrao nao existe: ${config.firebird.defaultDatabase}`);
  }

  const schedulers = config.schedulers || (config.scheduler ? [config.scheduler] : []);
  for (const scheduler of schedulers) {
    if (scheduler.databaseAlias && !aliases.has(scheduler.databaseAlias)) {
      throw new Error(`Banco do agendador nao existe: ${scheduler.databaseAlias}`);
    }
  }

  return config;
}

module.exports = {
  configPath,
  readConfig
};
