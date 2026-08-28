import assert from "node:assert/strict";
import test from "node:test";
import { getDefaultApiBaseUrl, normalizeApiBaseUrl } from "../src/lib/api-url.ts";

test("API padrao acompanha o IP ou nome usado para abrir o site", () => {
  for (const host of ["192.168.15.54", "192.168.15.99", "servidor-vendas", "localhost"]) {
    assert.equal(getDefaultApiBaseUrl(host), `http://${host}:3000`);
    for (const value of [null, undefined, "", "  ", "https://proactive-unnoticed-outfit.ngrok-free.dev/"]) {
      assert.equal(normalizeApiBaseUrl(value, host), `http://${host}:3000`);
    }
  }
  assert.equal(getDefaultApiBaseUrl(), "http://localhost:3000");
  assert.equal(getDefaultApiBaseUrl("[::1]"), "http://[::1]:3000");
});

test("configuracoes loopback salvas sao adaptadas no acesso remoto, preservando porta e caminho", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]) {
    assert.equal(normalizeApiBaseUrl(`http://${host}:3000/`, "192.168.15.54"), "http://192.168.15.54:3000");
  }
  assert.equal(normalizeApiBaseUrl("http://localhost:3010/vendas/", "servidor-vendas"), "http://servidor-vendas:3010/vendas");
});

test("URLs personalizadas e uso local continuam funcionando como antes", () => {
  for (const url of ["http://10.0.0.2:4000", "https://api.exemplo.com/vendas"]) {
    assert.equal(normalizeApiBaseUrl(`  ${url}/  `, "192.168.15.54"), url);
  }
  assert.equal(normalizeApiBaseUrl("http://localhost:3010/", "localhost"), "http://localhost:3010");
  assert.equal(normalizeApiBaseUrl("http://127.0.0.1:3000/", "127.0.0.1"), "http://127.0.0.1:3000");
});
