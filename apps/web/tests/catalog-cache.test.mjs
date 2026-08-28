import assert from "node:assert/strict";
import test from "node:test";
import { parseCatalogMeta, readCatalogSnapshot } from "../src/lib/catalog-cache.ts";

const key = "/api/estoque::filial:br";
const snapshot = "12345678-1234-1234-1234-123456789abc";
test("published snapshot is isolated from legacy cache, other branches and partial generations", async () => {
  const meta = parseCatalogMeta({ snapshot, chunks: 2, record_count: 2 });
  const data = await readCatalogSnapshot(key, meta, async (keys) => {
    assert.deepEqual(keys, [`${key}:central:${snapshot}:0`, `${key}:central:${snapshot}:1`]);
    return [
      { rota: keys[1], data: [{ id: 2 }] },
      { rota: keys[0], data: [{ id: 1 }] },
      { rota: `${key}:cache:0`, data: [{ id: "legacy" }] },
      { rota: `${key}:central:unfinished:0`, data: [{ id: "partial" }] },
    ];
  });
  assert.deepEqual(data, [{ id: 1 }, { id: 2 }]);
});
test("missing chunks and wrong counts fail instead of displaying an incomplete catalog", async () => {
  const meta = parseCatalogMeta({ snapshot, chunks: 1, record_count: 2 });
  await assert.rejects(
    readCatalogSnapshot(key, meta, async () => []),
    /incompleto/,
  );
  await assert.rejects(
    readCatalogSnapshot(key, meta, async (keys) => [{ rota: keys[0], data: [{ id: 1 }] }]),
    /inconsistente/,
  );
});
test("an empty published catalog is valid and never requests a legacy fallback", async () => {
  const meta = parseCatalogMeta({ snapshot, chunks: 0, record_count: 0 });
  assert.deepEqual(
    await readCatalogSnapshot(key, meta, () => assert.fail("No chunks expected")),
    [],
  );
  assert.throws(() => parseCatalogMeta({ snapshot: "*", chunks: 1, record_count: 1 }), /inválidos/);
});
test("chunk reads are paginated rather than silently truncated by the REST row limit", async () => {
  const batches = [];
  const data = await readCatalogSnapshot(
    key,
    { snapshot, chunks: 101, record_count: 101 },
    async (keys) => {
      batches.push(keys.length);
      return keys.map((rota) => ({ rota, data: [{ rota }] }));
    },
  );
  assert.deepEqual(batches, [50, 50, 1]);
  assert.equal(data.length, 101);
});
