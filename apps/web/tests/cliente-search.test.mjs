import assert from "node:assert/strict";
import test from "node:test";
import { normalizeClienteBusca } from "../src/lib/cliente-search.ts";

const documents = [
  { name: "CPF", formatted: "012.345.678-90", digits: "01234567890", partial: "345.678" },
  { name: "CNPJ", formatted: "01.234.567/0001-89", digits: "01234567000189", partial: "567/0001" },
];

for (const { name, formatted, digits, partial } of documents) {
  for (const stored of [formatted, digits]) {
    for (const query of [formatted, digits, partial]) {
      test(`${name}: cadastro ${stored}, pesquisa ${query}`, () => {
        assert.ok(normalizeClienteBusca(stored).includes(normalizeClienteBusca(query)));
      });
    }
  }

  test(`${name}: mantém zeros à esquerda`, () => {
    assert.equal(normalizeClienteBusca(formatted), digits);
  });
}

test("preserva nomes, acentos e separação entre palavras e campos", () => {
  assert.equal(
    normalizeClienteBusca("João D'Ávila Comércio-Ltda. 012.345.678-90 123 456"),
    "João D'Ávila Comércio-Ltda. 01234567890 123 456",
  );
  assert.ok(!normalizeClienteBusca("123 456").includes("123456"));
});

test("normaliza documento junto com nome sem descartar termos de busca", () => {
  assert.equal(normalizeClienteBusca("João 012.345.678-90"), "João 01234567890");
});

test("documentos diferentes não coincidem", () => {
  assert.ok(
    !normalizeClienteBusca("012.345.678-90").includes(normalizeClienteBusca("98765432100")),
  );
});

test("pesquisa vazia continua vazia", () => {
  assert.equal(normalizeClienteBusca(""), "");
});
