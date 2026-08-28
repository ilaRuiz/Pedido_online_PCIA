import assert from "node:assert/strict";
import test from "node:test";
import { handleAdminLogin } from "../src/lib/admin-login.server.ts";

const fixturePassword = "test-only-adm-credential";
const request = (senha) => new Request("http://localhost/auth/adm", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ senha }),
});

test("ADM valida no servidor sem devolver a senha e sem permitir cache", async () => {
  const response = await handleAdminLogin(request(fixturePassword), fixturePassword);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { ok: true });
});

test("ADM rejeita senha errada, vazia e configuracao ausente", async () => {
  for (const value of ["", "wrong", fixturePassword.toUpperCase()]) {
    assert.equal((await handleAdminLogin(request(value), fixturePassword)).status, 401);
  }
  assert.equal((await handleAdminLogin(request(""), "")).status, 503);
});

test("ADM rejeita metodos e dados invalidos", async () => {
  assert.equal((await handleAdminLogin(new Request("http://localhost/auth/adm"), fixturePassword)).status, 405);
  for (const value of [null, 1, {}, "x".repeat(1025)]) {
    assert.equal((await handleAdminLogin(request(value), fixturePassword)).status, 400);
  }
  const invalid = new Request("http://localhost/auth/adm", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{",
  });
  assert.equal((await handleAdminLogin(invalid, fixturePassword)).status, 400);
  const form = new Request("http://localhost/auth/adm", { method: "POST", body: "senha=invalid" });
  assert.equal((await handleAdminLogin(form, fixturePassword)).status, 415);
});
