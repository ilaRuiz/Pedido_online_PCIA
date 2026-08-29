import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import * as apiUrl from "../src/lib/api-url.ts";

const source = ts.transpileModule(
  fs.readFileSync(new URL("../src/lib/api-client.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

function createClient(filialCodigo) {
  const requests = [];
  const dependencies = {
    "@/integrations/supabase/client": { supabase: { from() { assert.fail("Sem acesso ao Supabase"); } } },
    "@/stores/auth-store": { useAuthStore: { getState: () => ({ session: { filialCodigo } }) } },
    "@/lib/catalog-cache": {},
    "@/lib/api-url": apiUrl,
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Dependencia nao simulada: ${name}`);
      return dependencies[name];
    },
    URLSearchParams,
    fetch: async (url, options) => {
      requests.push({ url, ...options });
      return { status: 201, ok: true, text: async () => '{"pedido_id":123}' };
    },
  });
  return { client: exports, requests };
}

test("pedidos usam filial interna 1 em cada banco, inclusive sessoes com identificadores antigos", async () => {
  for (const [session, alias] of [["dss", "dss"], ["br", "br"], ["1", "dss"], ["2", "br"]]) {
    const { client, requests } = createClient(session);
    const body = { parceiro: 55555, itens: [{ codproduto: 123 }], parcelas: [] };
    const result = await client.apiCall("/api/pedidos", { method: "POST", body, logToDb: false });
    assert.equal(result.pedido_id, 123);
    assert.equal(requests[0].url, `http://localhost:3000/api/${alias}/pedidos`);
    assert.deepEqual(JSON.parse(requests[0].body), { codfilial: 1, ...body });
    assert.equal(body.codfilial, undefined);
  }
});

test("banco explicito na opcao ou rota continua separado da filial interna", async () => {
  const { client, requests } = createClient("dss");
  await client.apiCall("/api/pedidos", { method: "POST", filial: "br", body: {}, logToDb: false });
  await client.apiCall("/api/br/pedidos", { method: "POST", body: {}, logToDb: false });
  for (const request of requests) {
    assert.equal(request.url, "http://localhost:3000/api/br/pedidos");
    assert.equal(JSON.parse(request.body).codfilial, 1);
  }
});

test("consultas e caches continuam isolados por banco sem corpo em GET", async () => {
  const { client, requests } = createClient("br");
  await client.apiCall("/api/estoque", { logToDb: false });
  assert.equal(requests[0].url, "http://localhost:3000/api/br/estoque");
  assert.equal(requests[0].body, undefined);
  assert.equal(client.cacheKey("/api/estoque"), "/api/estoque::filial:br");
  assert.equal(client.cacheKey("/api/estoque", "dss"), "/api/estoque::filial:dss");
});
