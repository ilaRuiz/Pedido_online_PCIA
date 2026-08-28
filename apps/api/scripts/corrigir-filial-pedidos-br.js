// Correcao pontual autorizada dos pedidos 556 e 557, em 27/08/2026.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readConfig } = require('../src/config');
const { executeTransaction, query, withDatabase, withTransaction } = require('../src/firebird');

const database = readConfig().firebird.databases.find(item => item.alias === 'br');
const destinoEsperado = 'C:\\Ultra\\Banco\\Piscina\\BR.FDB';
assert.ok(database && database.host === '127.0.0.1' && Number(database.port) === 3050);
assert.equal(path.win32.normalize(database.database).toLowerCase(), destinoEsperado.toLowerCase());

const sqlPedidos = `SELECT PEDIDO_ID, NUM_PEDIDO, CODFILIAL, PARCEIRO, SITUACAO_PEDIDO,
  VALOR_BRUTO, VALOR_LIQUIDO, VALOR_FRETE, VALOR_ACRESCIMO, VALOR_DESCONTO,
  QTD_PEDIDO, QTD_FATURADO, QTD_CANCELADO, QTD_EXPEDIDO
  FROM PEDIDOS WHERE PEDIDO_ID IN (556, 557) ORDER BY PEDIDO_ID`;
const sqlItens = `SELECT PEDIDO_ID, ITEM, CODPRODUTO, CODPRODUTO_CLAS, QTD_PEDIDO,
  PRECO, VALOR_BRUTO, VALOR_LIQUIDO, VALOR_ACRESCIMO, VALOR_DESCONTO
  FROM PEDIDOS_ITENS WHERE PEDIDO_ID IN (556, 557) ORDER BY PEDIDO_ID, ITEM`;
const sqlParcelas = `SELECT PEDIDO_ID, PARCELA, DATA_VENCIMENTO, VALOR, FORMA
  FROM PEDIDOS_PARCELAS WHERE PEDIDO_ID IN (556, 557) ORDER BY PEDIDO_ID, PARCELA`;

async function snapshot(executar) {
  return { pedidos: await executar(sqlPedidos), itens: await executar(sqlItens), parcelas: await executar(sqlParcelas) };
}

async function main() {
  const auditoria = path.join(os.tmpdir(), `correcao-br-filial-556-557-${Date.now()}.json`);
  let esperado;
  const resultado = await withTransaction(database, async transaction => {
    const filiais = await executeTransaction(transaction, 'SELECT CODFILIAL FROM FILIAIS WHERE CODFILIAL = 1');
    assert.equal(filiais.length, 1, 'Filial de destino 1 nao existe.');
    const antes = await snapshot(sql => executeTransaction(transaction, sql));
    assert.deepEqual(antes.pedidos.map(row => row.PEDIDO_ID), [556, 557]);
    for (const pedido of antes.pedidos) {
      assert.ok([1, 2].includes(pedido.CODFILIAL), 'Filial mudou desde o diagnostico.');
      assert.equal(pedido.PARCEIRO, 55555);
      assert.equal(pedido.SITUACAO_PEDIDO, 'DIGITADO', 'Situacao mudou; revisar antes de corrigir.');
      assert.equal(pedido.VALOR_LIQUIDO, pedido.PEDIDO_ID === 556 ? 1310 : 41);
    }
    assert.equal(antes.itens.length, 3);
    assert.equal(antes.parcelas.length, 2);
    fs.writeFileSync(auditoria, JSON.stringify({ banco: destinoEsperado, antes }, null, 2), { flag: 'wx' });

    esperado = { ...antes, pedidos: antes.pedidos.map(pedido => ({ ...pedido, CODFILIAL: 1 })) };
    for (const pedido of antes.pedidos.filter(row => row.CODFILIAL === 2)) {
      const retorno = await executeTransaction(transaction, `UPDATE PEDIDOS SET CODFILIAL = 1
        WHERE PEDIDO_ID = ? AND CODFILIAL = 2 AND PARCEIRO = 55555
          AND SITUACAO_PEDIDO = 'DIGITADO' AND VALOR_LIQUIDO = ?
        RETURNING PEDIDO_ID, CODFILIAL`, [pedido.PEDIDO_ID, pedido.VALOR_LIQUIDO]);
      const atualizado = Array.isArray(retorno) ? retorno[0] : retorno;
      assert.equal(atualizado?.PEDIDO_ID, pedido.PEDIDO_ID, 'Pedido mudou durante a correcao.');
      assert.equal(atualizado.CODFILIAL, 1);
    }
    const depois = await snapshot(sql => executeTransaction(transaction, sql));
    assert.deepEqual(depois, esperado, 'Valores, situacao, itens ou parcelas mudaram. A transacao sera revertida.');
    return depois;
  });

  // Outra conexao comprova que o COMMIT foi persistido.
  const confirmado = await withDatabase(database, db => snapshot(sql => query(db, sql)));
  assert.deepEqual(confirmado, esperado, 'Divergencia na verificacao apos o COMMIT; nao repetir sem revisar.');
  const registro = JSON.parse(fs.readFileSync(auditoria, 'utf8'));
  fs.writeFileSync(auditoria, JSON.stringify({ ...registro, confirmadoEm: new Date().toISOString(), depois: resultado }, null, 2));
  console.log(JSON.stringify({ confirmado: true, banco: database.alias, auditoria,
    pedidos: confirmado.pedidos.map(({ PEDIDO_ID, CODFILIAL, SITUACAO_PEDIDO, VALOR_LIQUIDO }) =>
      ({ PEDIDO_ID, CODFILIAL, SITUACAO_PEDIDO, VALOR_LIQUIDO })) }, null, 2));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
