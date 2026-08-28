import { apiCall, getApiDatabaseAlias, getFilialAtual } from "@/lib/api-client";

export const CATALOG_SYNC_ROUTES = ["/api/parceiros", "/api/estoque"] as const;
export type CatalogSyncRoute = (typeof CATALOG_SYNC_ROUTES)[number];

export function hojeLocal(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

/** Manual requests use the same server lock as the automatic scheduler. */
export async function syncCatalogRoute(
  rota: CatalogSyncRoute,
  options: { data?: string | null; replace?: boolean; filial?: string } = {},
) {
  const alias = getApiDatabaseAlias(options.filial ?? getFilialAtual());
  return apiCall<{
    incoming: number;
    total: number;
    state: {
      rota: string;
      last_sync_at: string;
      record_count: number;
      last_ok: boolean;
      last_error: string | null;
    };
  }>(`/sync/catalog/${alias}/${rota.slice("/api/".length)}`, {
    method: "POST",
    filial: alias,
    body: { data: options.data, full: !!options.replace },
    // The API logs the whole operation, including publication in Supabase.
    logToDb: false,
  });
}
