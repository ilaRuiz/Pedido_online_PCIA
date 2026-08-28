import assert from "node:assert/strict";
import test from "node:test";
import { produtoTemBaixa } from "../src/lib/produto-disponibilidade.ts";

test("produtos sem data de baixa continuam disponíveis, inclusive sem saldo", () => {
  for (const data of [null, undefined, "", "   "]) {
    assert.equal(produtoTemBaixa({ CODPRODUTO: 1000091, DATA_BAIXA: data, QTD_ESTOQUE: 0 }), false);
  }
  assert.equal(produtoTemBaixa({ CODPRODUTO: 1000091 }), false);
});

test("baixa do produto, classificação ou estoque bloqueia qualquer formato de data preenchido", () => {
  for (const campo of [
    "DATA_BAIXA",
    "data_baixa",
    "DTABAIXA",
    "dtabaixa",
    "Data_Baixa",
    "DATA_BAIXA_PRODUTO",
    "data_baixa_classificacao",
    "DATA_BAIXA_ESTOQUE",
  ]) {
    for (const value of ["2026-08-28", "28/08/2026", "2026-08-28T14:00:00Z"]) {
      assert.equal(produtoTemBaixa({ CODPRODUTO: 1000091, [campo]: value }), true);
    }
  }
});

test("um campo vazio não mascara a baixa em outro campo", () => {
  assert.equal(produtoTemBaixa({ DATA_BAIXA: null, DATA_BAIXA_PRODUTO: "2026-08-28" }), true);
  assert.equal(produtoTemBaixa({ DATA_BAIXA: "", data_baixa: "2026-08-28" }), true);
  assert.equal(produtoTemBaixa({ DATA_ATUALIZACAO: "2026-08-28" }), false);
});
