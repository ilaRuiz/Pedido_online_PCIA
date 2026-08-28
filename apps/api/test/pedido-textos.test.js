const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const { prepararTextosPedido } = require('../src/pedido-textos');

test('mantem campos opcionais vazios e enderecos dentro do limite', () => {
  for (const entrega of [undefined, null, '', 'Rua Sao Joao, 100', 'á'.repeat(200)]) {
    assert.deepEqual(prepararTextosPedido(undefined, '', entrega), {
      obsPedido: null, localEntrega: entrega
    });
  }
});

test('preserva observacoes existentes e dados do cliente diversos', () => {
  assert.deepEqual(prepararTextosPedido('Entregar pela manha', 'Cliente diversos: Maria', 'Rua A'), {
    obsPedido: 'Entregar pela manha\nCliente diversos: Maria', localEntrega: 'Rua A'
  });
});

test('resume enderecos de 201 e 319 caracteres e preserva o texto integral', () => {
  for (const tamanho of [201, 319]) {
    const entrega = 'á'.repeat(tamanho);
    const resultado = prepararTextosPedido('Observacao original', 'Cliente diversos: Maria', entrega);
    assert.equal(resultado.localEntrega, `${'á'.repeat(197)}...`);
    assert.equal(resultado.obsPedido,
      `Observacao original\nCliente diversos: Maria\nLocal de entrega completo: ${entrega}`);
  }
});

test('tambem preserva entrega longa sem cliente diversos ou observacoes', () => {
  const entrega = 'A'.repeat(319);
  const resultado = prepararTextosPedido(null, '', entrega);
  assert.equal(resultado.localEntrega.length, 200);
  assert.equal(resultado.obsPedido, `Local de entrega completo: ${entrega}`);
});

test('aceita exatamente 2000 caracteres de observacoes finais e rejeita 2001', () => {
  const entrega = 'A'.repeat(319);
  const extra = `\nCliente diversos: Maria\nLocal de entrega completo: ${entrega}`;
  const obs = 'O'.repeat(2000 - extra.length);
  assert.equal(prepararTextosPedido(obs, 'Cliente diversos: Maria', entrega).obsPedido.length, 2000);
  assert.throws(() => prepararTextosPedido(`${obs}O`, 'Cliente diversos: Maria', entrega),
    { statusCode: 400, message: /OBS_PEDIDO.*2000.*2001/ });
});

test('valida observacoes longas mesmo sem excedente de entrega', () => {
  assert.equal(prepararTextosPedido('O'.repeat(2000), '', 'Rua A').obsPedido.length, 2000);
  assert.throws(() => prepararTextosPedido('O'.repeat(2001), '', 'Rua A'), { statusCode: 400 });
});

test('rejeita tipos invalidos sem transforma-los silenciosamente em texto', () => {
  for (const valor of [123, false, {}, []]) {
    assert.throws(() => prepararTextosPedido(valor, '', ''), { statusCode: 400, message: /obs_pedido/ });
    assert.throws(() => prepararTextosPedido('', '', valor), { statusCode: 400, message: /dsc_local_entrega/ });
  }
});

function criarCenarioGravacao({ produtosBaixados = [] } = {}) {
  const comandos = [];
  const bancos = [];
  const app = { use() {}, get() {}, post() {}, listen() { return { on() {} }; } };
  const express = Object.assign(() => app, { json() {} });
  const dependencias = {
    cors: () => {},
    express,
    './config': { readConfig: () => ({ server: {}, firebird: { defaultDatabase: 'dss' } }) },
    './queries': {},
    './scheduler': { startScheduler() {} },
    './catalog-runtime': { createCatalogRuntime: () => ({ start() {}, status() {} }) },
    './pedido-textos': { prepararTextosPedido },
    './firebird': {
      createDatabaseRegistry: () => ({ getDatabaseConfig: alias => ({ alias }) }),
      withTransaction: async (config, callback) => {
        bancos.push(config.alias);
        return callback({ alias: config.alias });
      },
      executeTransaction: async (transaction, sql, params) => {
        comandos.push({ sql, params });
        if (sql.includes('FROM FILIAIS')) {
          const filiais = transaction.alias === 'dss' ? [1, 2] : [1];
          return filiais.includes(params[0]) ? [{ CODFILIAL: params[0] }] : [];
        }
        if (sql.includes('FROM PRODUTOS p')) {
          return produtosBaixados.some(item => item.banco === transaction.alias
            && item.codigo === params[2] && (item.classificacao == null || item.classificacao === params[0]))
            ? [{ CODPRODUTO: params[2] }] : [];
        }
        return sql.includes('GEN_ID(') ? [{ PEDIDO_ID: 123 }] : [];
      }
    }
  };
  // Carrega o fluxo real, mas nao abre servidor, agenda tarefas ou acessa o banco.
  const insertPedido = vm.runInNewContext(
    `${fs.readFileSync(require.resolve('../src/server'), 'utf8')}\ninsertPedido;`,
    { require: name => {
      assert.ok(Object.hasOwn(dependencias, name), `Dependencia nao simulada: ${name}`);
      return dependencias[name];
    } }
  );
  const entrega = 'á'.repeat(319);
  const body = {
    codfilial: 1,
    obs_pedido: 'Entregar pela manha',
    dsc_local_entrega: entrega,
    cliente_diversos: true,
    cliente_diversos_data: { nome: 'Maria', cpf: '12345678901' },
    itens: [{ item: 1, codproduto: 1000091, codproduto_clas: 1, obs_item: 'Observacao do item' }],
    parcelas: [{ parcela: '1', valor: 10 }]
  };
  const response = { status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
  return { comandos, bancos, insertPedido, entrega, body, response };
}

test('gravacao usa textos tratados no DSS e BR e valida antes de abrir transacao', async () => {
  const { comandos, bancos, insertPedido, entrega, body, response } = criarCenarioGravacao();
  for (const alias of ['dss', 'br']) {
    comandos.length = 0;
    await insertPedido(response, alias, body);
    assert.equal(response.code, 201);
    assert.equal(response.data.itens, 1);
    assert.equal(response.data.parcelas, 1);
    const pedido = comandos.find(({ sql }) => /INSERT INTO PEDIDOS\s*\(/.test(sql));
    assert.equal(pedido.params[17], `${'á'.repeat(197)}...`);
    assert.equal(pedido.params[13],
      `Entregar pela manha\nCliente diversos: Maria | CPF/CNPJ parceiro: 12345678901\nLocal de entrega completo: ${entrega}`);
    assert.equal(pedido.params[9], 1);
    assert.equal(comandos.length, 6);
    assert.match(comandos[0].sql, /FROM FILIAIS/);
  }
  assert.deepEqual(bancos, ['dss', 'br']);
  assert.equal(body.dsc_local_entrega, entrega);
  comandos.length = 0;
  await assert.rejects(() => insertPedido(response, 'dss', { ...body, obs_pedido: 'O'.repeat(2001) }),
    { statusCode: 400, message: /OBS_PEDIDO/ });
  assert.deepEqual(bancos, ['dss', 'br']);
  assert.equal(comandos.length, 0);
});

test('filial inexistente no banco escolhido e rejeitada antes de gerar numero ou inserir dados', async () => {
  const { comandos, insertPedido, body, response } = criarCenarioGravacao();
  await assert.rejects(() => insertPedido(response, 'br', { ...body, codfilial: 2 }),
    { statusCode: 400, message: /Filial 2 nao cadastrada no banco br/ });
  assert.equal(comandos.length, 1);
  assert.match(comandos[0].sql, /FROM FILIAIS/);
  assert.equal(response.code, undefined);

  // A mesma filial pode existir em outro banco; a validacao nao deve fixa-la em 1.
  await insertPedido(response, 'dss', { ...body, codfilial: '2' });
  assert.equal(response.code, 201);
  const pedido = comandos.find(({ sql }) => /INSERT INTO PEDIDOS\s*\(/.test(sql));
  assert.equal(pedido.params[9], 2);
});

test('filial ausente ou malformada e rejeitada sem abrir transacao', async () => {
  const { comandos, bancos, insertPedido, body, response } = criarCenarioGravacao();
  for (const codfilial of [undefined, null, '', ' ', true, [], {}, 0, -1, 1.5, '1.5', '1abc', '1 OR 1=1']) {
    await assert.rejects(() => insertPedido(response, 'br', { ...body, codfilial }),
      { statusCode: 400, message: /codfilial/ });
  }
  assert.equal(comandos.length, 0);
  assert.equal(bancos.length, 0);
});

test('produto baixado no ERP bloqueia rascunho antigo antes de gerar número ou gravar', async () => {
  for (const banco of ['dss', 'br']) {
    const { comandos, insertPedido, body, response } = criarCenarioGravacao({
      produtosBaixados: [{ banco, codigo: 1000091 }]
    });
    await assert.rejects(insertPedido(response, banco, body), { statusCode: 409, message: /1000091.*data de baixa/ });
    assert.equal(comandos.length, 2);
    assert.ok(comandos.every(item => !/INSERT|GEN_ID/.test(item.sql)));
    assert.match(comandos[1].sql, /p\.DTABAIXA IS NOT NULL/);
    assert.match(comandos[1].sql, /pc\.DATA_BAIXA IS NOT NULL/);
    assert.match(comandos[1].sql, /xe\.DATA_BAIXA IS NOT NULL/);
    assert.equal(response.code, undefined);
  }
});

test('baixa de uma classificação ou banco não bloqueia outra classificação ou banco', async () => {
  const { comandos, insertPedido, body, response } = criarCenarioGravacao({
    produtosBaixados: [{ banco: 'br', codigo: 1000091, classificacao: 2 }]
  });
  await insertPedido(response, 'br', body);
  assert.equal(response.code, 201);
  await insertPedido(response, 'dss', { ...body, itens: [{ ...body.itens[0], codproduto_clas: 2 }] });
  assert.equal(response.code, 201);
  comandos.length = 0;
  await assert.rejects(insertPedido(response, 'br', { ...body, itens: [{ ...body.itens[0], codproduto_clas: 2 }] }), { statusCode: 409 });
  assert.ok(comandos.every(item => !/INSERT|GEN_ID/.test(item.sql)));
});
