const cors = require('cors');
const express = require('express');

const { configPath, readConfig } = require('./config');
const { createDatabaseRegistry, execute, executeTransaction, query, withDatabase, withTransaction } = require('./firebird');
const { findQuery, listQueries } = require('./queries');
const { startScheduler } = require('./scheduler');
const { prepararTextosPedido } = require('./pedido-textos');
const { createCatalogRuntime } = require('./catalog-runtime');

const config = readConfig();
const databaseRegistry = createDatabaseRegistry(config);
const catalogRuntime = createCatalogRuntime(config, databaseRegistry);
const app = express();

app.use(cors({ origin: config.server.corsOrigin || '*' }));
app.use(express.json({ limit: '2mb' }));

function asyncHandler(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

async function runQuery(response, databaseAlias, sql, params = []) {
  const databaseConfig = databaseRegistry.getDatabaseConfig(databaseAlias);
  const rows = await withDatabase(databaseConfig, (database) => query(database, sql, params));
  response.json({
    database: databaseConfig.alias,
    count: rows.length,
    data: rows
  });
}

function getFilteredQuery(queryDefinition, rawDate) {
  if (!queryDefinition.updatedAtColumn || rawDate === undefined) {
    return { sql: queryDefinition.sql, params: [] };
  }

  if (typeof rawDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    const error = new Error('O parametro data deve estar no formato AAAA-MM-DD.');
    error.statusCode = 400;
    throw error;
  }

  const [year, month, day] = rawDate.split('-').map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (
    parsedDate.getUTCFullYear() !== year
    || parsedDate.getUTCMonth() !== month - 1
    || parsedDate.getUTCDate() !== day
  ) {
    const error = new Error('O parametro data deve conter uma data valida.');
    error.statusCode = 400;
    throw error;
  }

  return {
    sql: `${queryDefinition.sql}\nAND ${queryDefinition.updatedAtColumn} >= CAST(? AS DATE)`,
    params: [rawDate]
  };
}

function getInsertData(data, table) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length === 0) {
    const error = new Error(`Informe os campos para inserir em ${table}`);
    error.statusCode = 400;
    throw error;
  }

  const entries = Object.entries(data);
  if (entries.some(([column]) => !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(column))) {
    const error = new Error(`Nome de coluna invalido em ${table}`);
    error.statusCode = 400;
    throw error;
  }

  return {
    sql: `INSERT INTO ${table} (${entries.map(([column]) => column).join(', ')}) VALUES (${entries.map(() => '?').join(', ')})`,
    params: entries.map(([, value]) => value)
  };
}

function parseMoney(value, field, defaultValue = 0) {
  if (value === undefined || value === null || value === '') return defaultValue;
  const normalized = typeof value === 'string'
    ? (() => {
        const text = value.trim();
        return text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
      })()
    : value;
  const number = Number(normalized);
  if (!Number.isFinite(number)) {
    const error = new Error(`${field} deve ser um valor numerico.`);
    error.statusCode = 400;
    throw error;
  }
  return number;
}

async function insertPedido(response, databaseAlias, body) {
  if (!body || typeof body !== 'object') {
    response.status(400).json({ error: 'Informe um objeto JSON.' });
    return;
  }

  const itens = body.itens || [];
  const parcelas = body.parcelas || [];
  if (!Array.isArray(itens) || !Array.isArray(parcelas)) {
    response.status(400).json({ error: 'itens e parcelas devem ser arrays.' });
    return;
  }

  const codfilial = typeof body.codfilial === 'number'
    ? body.codfilial
    : typeof body.codfilial === 'string' && /^\d+$/.test(body.codfilial.trim())
      ? Number(body.codfilial.trim())
      : NaN;
  if (!Number.isSafeInteger(codfilial) || codfilial <= 0) {
    const error = new Error('codfilial deve informar o codigo inteiro positivo de uma filial cadastrada.');
    error.statusCode = 400;
    throw error;
  }

  const itensNormalizados = itens.map((item, index) => ({
    ...item,
    preco: parseMoney(item.preco, `itens[${index}].preco`),
    valor_bruto: parseMoney(item.valor_bruto, `itens[${index}].valor_bruto`),
    valor_acrescimo: parseMoney(item.valor_acrescimo, `itens[${index}].valor_acrescimo`),
    valor_desconto: parseMoney(item.valor_desconto, `itens[${index}].valor_desconto`),
    valor_liquido: parseMoney(item.valor_liquido, `itens[${index}].valor_liquido`)
  }));
  const valorFrete = parseMoney(body.valor_frete, 'valor_frete');
  const valorBruto = parseMoney(body.valor_bruto, 'valor_bruto');
  const valorLiquido = parseMoney(body.valor_liquido, 'valor_liquido');

  const databaseConfig = databaseRegistry.getDatabaseConfig(databaseAlias);
  const clienteDiversosData = body.cliente_diversos_data && typeof body.cliente_diversos_data === 'object'
    ? body.cliente_diversos_data
    : {};
  const cpfCnpjParceiro = body.cpf_cnpj_parceiro
    ?? clienteDiversosData.cpf_cnpj_parceiro
    ?? clienteDiversosData.cpf
    ?? clienteDiversosData.documento;
  const clienteDiversosObs = body.cliente_diversos || cpfCnpjParceiro
    ? formatClienteDiversosObs({ ...clienteDiversosData, cpf_cnpj_parceiro: cpfCnpjParceiro })
    : '';
  const { obsPedido, localEntrega } = prepararTextosPedido(
    body.obs_pedido, clienteDiversosObs, body.dsc_local_entrega
  );
  const result = await withTransaction(databaseConfig, async (transaction) => {
    const filiais = await executeTransaction(
      transaction, 'SELECT CODFILIAL FROM FILIAIS WHERE CODFILIAL = ?', [codfilial]
    );
    if (filiais.length === 0) {
      const error = new Error(`Filial ${codfilial} nao cadastrada no banco ${databaseConfig.alias}. Informe uma filial valida para esse banco.`);
      error.statusCode = 400;
      throw error;
    }

    // Check the live ERP before generating a number or writing any part of the order.
    // This also protects sellers with an old tab or a draft created before the baixa.
    const verificados = new Set();
    for (const item of itensNormalizados) {
      const key = `${item.codproduto}:${item.codproduto_clas}`;
      if (verificados.has(key)) continue;
      verificados.add(key);
      const baixados = await executeTransaction(transaction, `
        SELECT FIRST 1 p.CODPRODUTO
        FROM PRODUTOS p
        LEFT JOIN PRODUTOS_CLAS pc ON pc.CODPRODUTO = p.CODPRODUTO
          AND pc.CODPRODUTO_CLAS = ?
        LEFT JOIN X_ESTOQUE xe ON xe.CODPRODUTO = p.CODPRODUTO
          AND xe.CODPRODUTO_CLAS = ?
        WHERE p.CODPRODUTO = ?
          AND (p.DTABAIXA IS NOT NULL OR pc.DATA_BAIXA IS NOT NULL OR xe.DATA_BAIXA IS NOT NULL)
      `, [item.codproduto_clas, item.codproduto_clas, item.codproduto]);
      if (baixados.length > 0) {
        const error = new Error(`Produto ${item.codproduto} (classificacao ${item.codproduto_clas}) possui data de baixa e nao pode ser vendido. Remova-o do pedido.`);
        error.statusCode = 409;
        throw error;
      }
    }

    const pedidoRows = await executeTransaction(
      transaction,
      'SELECT GEN_ID(GEN_PEDIDO_VENDA, 1) AS PEDIDO_ID FROM RDB$DATABASE'
    );
    const pedidoId = pedidoRows[0].PEDIDO_ID;

    await executeTransaction(transaction, `
      INSERT INTO PEDIDOS (
        PEDIDO_ID, NUM_PEDIDO, PARCEIRO, DATA_PEDIDO, DATA_DIGITACAO,
        DATA_PREV_ENTREGA, SITUACAO_PEDIDO, VENDEDOR, CODCONDREC, CODOPER, FORMA,
        OPERADOR, CODFILIAL, QTD_SUBSTITUIDO, VALOR_FRETE, VALOR_BRUTO,
        VALOR_LIQUIDO, OBS_PEDIDO, CONTATO_NOME, CONTATO_EMAIL,
        CONTATO_TELEFONE, DSC_LOCAL_ENTREGA, NUM_PEDIDO_CLIENTE
      ) VALUES (?, CAST(? AS VARCHAR(15)), ?, ?, CURRENT_DATE, CURRENT_DATE,
        'DIGITADO', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS VARCHAR(15)))
    `, [
      pedidoId, pedidoId, body.parceiro, body.data_pedido, body.vendedor,
      body.codcondrec, body.codoper, body.forma, body.operador, codfilial,
      valorFrete, valorBruto, valorLiquido, obsPedido, body.contato_nome,
      body.contato_email, body.contato_telefone, localEntrega, pedidoId
    ]);

    for (const item of itensNormalizados) {
      await executeTransaction(transaction, `
        INSERT INTO PEDIDOS_ITENS (
          PEDIDO_ID, ITEM, CODPRODUTO, CODPRODUTO_CLAS, QTD_PEDIDO,
          QTD_SUBSTITUIDO, PRECO, VALOR_BRUTO, VALOR_ACRESCIMO,
          VALOR_DESCONTO, VALOR_LIQUIDO, DESCRICAO_UNMED, UND_MEDIDA,
          QTD_UNMED, OBS
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, 1), ?)
      `, [
        pedidoId, item.item, item.codproduto, item.codproduto_clas,
        item.qtd_pedido, item.preco, item.valor_bruto, item.valor_acrescimo,
        item.valor_desconto, item.valor_liquido, item.descricao_unmed,
        item.und_medida, item.qtd_unmed, item.obs_item
      ]);
    }
    for (const parcela of parcelas) {
      await executeTransaction(transaction, `
        INSERT INTO PEDIDOS_PARCELAS (
          PEDIDO_ID, PARCELA, DATA_VENCIMENTO, VALOR,
          VALOR_JUROS_PREFIXADO, IDN_ENTRADA, FORMA
        ) VALUES (?, ?, ?, ?, 0, 'N', ?)
      `, [pedidoId, parcela.parcela, parcela.data_vencimento, parcela.valor, parcela.forma]);
    }
    return { pedido_id: pedidoId, itens: itensNormalizados.length, parcelas: parcelas.length };
  });

  response.status(201).json({ message: 'Pedido gravado com sucesso.', ...result });
}

function formatClienteDiversosObs(cliente) {
  if (!cliente || typeof cliente !== 'object') return '';
  const fields = [
    ['Cliente diversos', cliente.nome],
    ['CPF/CNPJ parceiro', cliente.cpf_cnpj_parceiro || cliente.cpf || cliente.documento],
    ['Telefone', cliente.telefone],
    ['Endereço', [cliente.endereco, cliente.numero, cliente.complemento, cliente.bairro].filter(Boolean).join(', ')],
    ['Cidade', [cliente.municipio, cliente.uf].filter(Boolean).join('/')],
    ['CEP', cliente.cep],
    ['Referência', cliente.referencia],
  ].filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '');
  return fields.map(([label, value]) => `${label}: ${String(value).trim()}`).join(' | ');
}

async function insertParceiro(response, databaseAlias, body) {
  const databaseConfig = databaseRegistry.getDatabaseConfig(databaseAlias);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    response.status(400).json({ error: 'Informe um objeto JSON com os dados do parceiro.' });
    return;
  }

  const result = await withTransaction(databaseConfig, async (transaction) => {
    const documento = String(body.cnpj || body.cpf || body.documento || '').replace(/\D/g, '');
    if (documento && documento.length !== 11 && documento.length !== 14) {
      const error = new Error('CPF/CNPJ deve conter 11 ou 14 dígitos.');
      error.statusCode = 400;
      throw error;
    }
    if (documento) {
      const existentes = await executeTransaction(transaction, `
        SELECT FIRST 1 PARCEIRO FROM PARCEIROS
        WHERE CPF = ? OR CNPJ = ?
      `, [documento, documento]);
      if (existentes.length > 0) {
        const error = new Error(`Já existe parceiro cadastrado para este CPF/CNPJ (código ${existentes[0].PARCEIRO}).`);
        error.statusCode = 409;
        throw error;
      }
    }
    const nextCodeRows = await executeTransaction(
      transaction,
      'SELECT COALESCE(MAX(PARCEIRO), 0) + 1 AS PROXIMO_PARCEIRO FROM PARCEIROS'
    );
    const parceiro = nextCodeRows[0].PROXIMO_PARCEIRO;

    await executeTransaction(transaction, `
      INSERT INTO PARCEIROS (
        PARCEIRO, RAZAO_SOCIAL, FANTASIA, CODCIDADE, CODFILIAL_CADASTRO,
        IDNSALDOSCC, IDN_PRECO_CUSTO_OUTRAS_SAIDAS, COD_EXIGIBILIDADEISS,
        ATIVO, DATA_CADASTRO, PESSOA_FJ, CNPJ, CPF, EMAIL, TELEFONE,
        CELULAR, ENDERECO, NUMERO, COMPLEMENTO, BAIRRO, UF, CEP, IDN_CLIENTE,
        IDN_FORNECEDOR
      ) VALUES (?, ?, ?, ?, ?, 'S', 'S', 1, 'S', CURRENT_DATE, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      parceiro, body.razao_social, body.fantasia, body.codcidade,
      body.codfilial_cadastro, body.pessoa_fj, body.cnpj, body.cpf,
      body.email, body.telefone, body.celular, body.endereco, body.numero,
      body.complemento, body.bairro, body.uf, body.cep, body.idn_cliente, body.idn_fornecedor
    ]);

    return { parceiro };
  });

  response.status(201).json({ message: 'Parceiro gravado com sucesso.', ...result });
}

app.get('/health', (request, response) => {
  response.json({
    status: 'ok',
    config: configPath,
    defaultDatabase: config.firebird.defaultDatabase
  });
});

app.get('/sync/catalog', (request, response) => response.json(catalogRuntime.status()));
app.post('/sync/catalog/:alias/:route', asyncHandler(async (request, response) => {
  const result = await catalogRuntime.sync(request.params.alias, request.params.route, {
    full: request.body?.full, data: request.body?.data, trigger: 'manual'
  });
  response.json(result);
}));

app.get('/api', (request, response) => {
  response.json({
    databases: databaseRegistry.listDatabases(),
    queries: listQueries()
  });
});

app.get('/api/databases', (request, response) => {
  response.json(databaseRegistry.listDatabases());
});

app.post('/api/pedidos', asyncHandler((request, response) => insertPedido(response, config.firebird.defaultDatabase, request.body)));
app.post('/api/:databaseAlias/pedidos', asyncHandler((request, response) => insertPedido(response, request.params.databaseAlias, request.body)));
app.post('/api/parceiros', asyncHandler((request, response) => insertParceiro(response, config.firebird.defaultDatabase, request.body)));
app.post('/api/:databaseAlias/parceiros', asyncHandler((request, response) => insertParceiro(response, request.params.databaseAlias, request.body)));

app.get('/api/:route', asyncHandler(async (request, response, next) => {
  const route = request.params.route;
  const queryDefinition = findQuery(route);

  if (!queryDefinition) {
    response.status(404).json({ error: `Consulta nao encontrada: ${route}` });
    return;
  }

  const filteredQuery = getFilteredQuery(queryDefinition, request.query.data);
  await runQuery(response, config.firebird.defaultDatabase, filteredQuery.sql, filteredQuery.params);
}));

app.get('/api/:databaseAlias/:route', asyncHandler(async (request, response) => {
  const queryDefinition = findQuery(request.params.route);

  if (!queryDefinition) {
    response.status(404).json({ error: `Consulta nao encontrada: ${request.params.route}` });
    return;
  }

  const filteredQuery = getFilteredQuery(queryDefinition, request.query.data);
  await runQuery(response, request.params.databaseAlias, filteredQuery.sql, filteredQuery.params);
}));

app.use((error, request, response, next) => {
  const statusCode = error.statusCode || 500;

  response.status(statusCode).json({
    error: error.message
  });
});

const port = Number(config.server.port || 3000);

const server = app.listen(port, () => {
  console.log(`API Vendas Firebird rodando em http://localhost:${port}`);
  console.log(`Configuracao carregada de ${configPath}`);
  catalogRuntime.start();
  startScheduler(config, databaseRegistry);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[API] A porta ${port} ja esta em uso. A API pode estar aberta em outra janela.`);
    console.error(`[API] Verifique http://localhost:${port}/health. Para reiniciar, encerre a instancia anterior com Ctrl+C na janela dela e execute npm start novamente.`);
    console.error('[API] Se a porta pertencer a outro programa, altere server.port no config.json e ajuste os clientes e o tunel para a nova porta.');
  } else {
    console.error('[API] Nao foi possivel iniciar o servidor:', error.message);
  }
  process.exitCode = 1;
});
