export interface CatalogSnapshotMeta {
  snapshot: string;
  chunks: number;
  record_count: number;
  completed_at: string;
}

export function parseCatalogMeta(value: unknown): CatalogSnapshotMeta {
  const meta = value as CatalogSnapshotMeta | null;
  if (
    !meta ||
    !/^[a-f0-9-]{36}$/.test(meta.snapshot) ||
    !Number.isInteger(meta.chunks) ||
    meta.chunks < 0 ||
    meta.chunks > 10000 ||
    !Number.isInteger(meta.record_count) ||
    meta.record_count < 0
  )
    throw new Error("Metadados do catálogo central inválidos.");
  return meta;
}

/** Read exactly one published generation; partial uploads never reach the screen. */
export async function readCatalogSnapshot(
  key: string,
  meta: CatalogSnapshotMeta,
  readRows: (keys: string[]) => Promise<{ rota: string; data: unknown }[]>,
): Promise<any[]> {
  const records: any[] = [];
  for (let start = 0; start < meta.chunks; start += 50) {
    const keys = Array.from(
      { length: Math.min(50, meta.chunks - start) },
      (_, offset) => `${key}:central:${meta.snapshot}:${start + offset}`,
    );
    const rows = new Map((await readRows(keys)).map((row) => [row.rota, row.data]));
    for (const chunkKey of keys) {
      const chunk = rows.get(chunkKey);
      if (!Array.isArray(chunk))
        throw new Error("Catálogo central incompleto. Tente atualizar novamente.");
      records.push(...chunk);
    }
  }
  if (records.length !== meta.record_count)
    throw new Error("Contagem do catálogo central inconsistente.");
  return records;
}
