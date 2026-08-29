import { supabase } from "@/integrations/supabase/client";
import { useAuthStore } from "@/stores/auth-store";
import { parseCatalogMeta, readCatalogSnapshot } from "@/lib/catalog-cache";
import { getDefaultApiBaseUrl, normalizeApiBaseUrl } from "@/lib/api-url";

export { normalizeApiBaseUrl } from "@/lib/api-url";
export const DEFAULT_BASE_URL = getDefaultApiBaseUrl();
const STORAGE_KEY = "delta.api_base_url";

export function getApiBaseUrl(): string {
  if (typeof window === "undefined") return DEFAULT_BASE_URL;
  return normalizeApiBaseUrl(localStorage.getItem(STORAGE_KEY));
}

export function setApiBaseUrl(url: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, normalizeApiBaseUrl(url));
}

export interface ApiCallOptions {
  method?: string;
  operador?: string;
  logToDb?: boolean;
  data?: string | null; // AAAA-MM-DD; filtro incremental aceito por estoque/parceiros
  body?: unknown;
  filial?: string | number | null;
}

/**
 * O middleware novo separa os bancos pelo alias da rota. Os cadastros atuais
 * usam 1 para DSS e 2 para BR; os próprios aliases também são aceitos.
 * Esses identificadores escolhem o banco, não o CODFILIAL dentro dele.
 */
export function getApiDatabaseAlias(filial: string | number | null | undefined): "dss" | "br" {
  const value = String(filial ?? getFilialAtual())
    .trim()
    .toLowerCase();
  return value === "2" || value === "br" ? "br" : "dss";
}

const INDIVIDUAL_API_ROUTES = new Set(["/api/estoque", "/api/parceiros", "/api/pedidos"]);

export function isIndividualApiRoute(path: string): boolean {
  const route = path.split("?", 1)[0].replace(/^\/api\/(?:dss|br)\//i, "/api/");
  return INDIVIDUAL_API_ROUTES.has(route);
}

export function withApiDatabaseAlias(path: string, filial?: string | number | null): string {
  if (!path.startsWith("/api/") || /^\/api\/(?:dss|br)(?:\/|$)/i.test(path)) return path;
  const alias = isIndividualApiRoute(path) ? getApiDatabaseAlias(filial) : "dss";
  return path.replace("/api/", `/api/${alias}/`);
}

/** A filial é sempre obtida da sessão, nunca de uma escolha feita no pedido. */
export function getFilialAtual(): string {
  return String(useAuthStore.getState().session?.filialCodigo ?? "dss").trim() || "dss";
}

export function cacheKey(rota: string, filial = getFilialAtual()): string {
  return isIndividualApiRoute(rota)
    ? `${rota}::filial:${getApiDatabaseAlias(filial)}`
    : `${rota}::shared:dss`;
}

export async function apiCall<T = any>(
  path: string,
  { method = "GET", operador, logToDb = true, data: dataFiltro, body, filial }: ApiCallOptions = {},
): Promise<T> {
  const base = getApiBaseUrl();
  const resolvedPath = withApiDatabaseAlias(path, filial);
  const sep = resolvedPath.includes("?") ? "&" : "?";
  const params = new URLSearchParams();
  if (dataFiltro) params.set("data", dataFiltro);
  const query = params.size > 0 ? `${sep}${params.toString()}` : "";
  const url = `${base}${resolvedPath.startsWith("/") ? "" : "/"}${resolvedPath}${query}`;
  // DSS e BR são bancos separados; ambos usam a filial interna 1.
  const codfilial = 1;
  // Mantém compatibilidade com middlewares que leem a filial do corpo do POST
  // em vez da query string. Um valor fornecido pelo chamador nunca é sobrescrito.
  const requestBody =
    body && typeof body === "object" && !Array.isArray(body) && method.toUpperCase() !== "GET"
      ? { codfilial, ...(body as Record<string, unknown>) }
      : body;
  const start = Date.now();
  let status = 0;
  let ok = false;
  let errorMsg: string | null = null;
  let data: any = null;

  try {
    const res = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        ...(requestBody !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: requestBody === undefined ? undefined : JSON.stringify(requestBody),
    });
    status = res.status;
    ok = res.ok;
    const text = await res.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      errorMsg = typeof data === "string" ? data : data?.error || `HTTP ${res.status}`;
      throw new Error(errorMsg || "Erro na API");
    }
    // Desembrulha envelopes comuns da API. Algumas versões do middleware usam
    // o nome da rota como chave (ex.: { parceiros: [...] }).
    if (
      data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      (Array.isArray((data as any).data) ||
        Array.isArray((data as any).rows) ||
        Array.isArray((data as any).result) ||
        Array.isArray((data as any).items) ||
        Array.isArray((data as any).parceiros) ||
        Array.isArray((data as any).clientes) ||
        Array.isArray((data as any).estoque) ||
        Array.isArray((data as any).produtos))
    ) {
      const arr =
        (data as any).data ??
        (data as any).rows ??
        (data as any).result ??
        (data as any).items ??
        (data as any).parceiros ??
        (data as any).clientes ??
        (data as any).estoque ??
        (data as any).produtos;
      return arr as T;
    }
    // Alguns middlewares devolvem o array dentro de um envelope adicional.
    if (data && typeof data === "object" && !Array.isArray(data)) {
      const nested = Object.values(data).find((value) => Array.isArray(value));
      if (nested) return nested as T;
    }
    return data as T;
  } catch (err: any) {
    errorMsg = err?.message || String(err);
    throw err;
  } finally {
    const duration = Date.now() - start;
    if (logToDb) {
      // fire and forget
      supabase
        .from("sync_logs")
        .insert({
          operador: operador ?? null,
          rota: resolvedPath,
          method,
          status_code: status || null,
          duration_ms: duration,
          ok,
          error_message: errorMsg,
          payload: ok ? null : (data ?? null),
        })
        .then(() => {});
    }
  }
}

// ---------- Cache dos payloads sincronizados (tabela api_cache no banco) ----------
export async function getCachedPayload<T = any>(
  rota: string,
  filial = getFilialAtual(),
): Promise<T | null> {
  const aliases =
    rota === "/api/parceiros"
      ? [rota, "/api/clientes", "/api/parceiros-clientes", "/api/clientes-parceiros"]
      : [rota];

  // Busca a rota principal separadamente. Assim, uma segunda linha antiga
  // de alias nunca impede o retorno do cache correto.
  for (const alias of aliases) {
    const { data, error } = await supabase
      .from("api_cache")
      .select("data, record_count")
      .eq("rota", cacheKey(alias, filial))
      .limit(1);
    const row = Array.isArray(data) ? data[0] : null;
    if (!error && row?.data != null) return row.data as T;
  }
  return null;
}

export async function setCachedPayload(rota: string, data: any, filial = getFilialAtual()) {
  if (rota === "/api/parceiros" || rota === "/api/estoque") {
    throw new Error("O catálogo é gravado exclusivamente pela sincronização central da API.");
  }
  const count = Array.isArray(data) ? data.length : 0;
  const { error } = await supabase
    .from("api_cache")
    .upsert({ rota: cacheKey(rota, filial), data, record_count: count });
  if (error) throw new Error(`Falha ao salvar cache ${rota}: ${error.message}`);
}

const LARGE_CACHE_SEPARATOR = ":cache:";

/** Carrega os blocos de um cadastro grande salvos na tabela api_cache. */
export async function getLargeCachedPayload(
  rota: string,
  filial = getFilialAtual(),
): Promise<any[]> {
  const centralKey = cacheKey(rota, filial);
  const { data: metadata, error: metadataError } = await supabase
    .from("api_cache")
    .select("data")
    .eq("rota", `${centralKey}:central:meta`)
    .maybeSingle();
  if (metadataError)
    throw new Error(`Falha ao carregar catálogo ${rota}: ${metadataError.message}`);
  if (metadata) {
    return readCatalogSnapshot(centralKey, parseCatalogMeta(metadata.data), async (keys) => {
      const { data, error } = await supabase.from("api_cache").select("rota,data").in("rota", keys);
      if (error) throw new Error(`Falha ao carregar catálogo ${rota}: ${error.message}`);
      return data ?? [];
    });
  }
  // Read-only fallback during rollout. Old browser writes cannot touch central generations.
  const prefix = `${cacheKey(rota, filial)}${LARGE_CACHE_SEPARATOR}`;
  const { data, error } = await supabase
    .from("api_cache")
    .select("rota, data")
    .like("rota", `${prefix}%`);
  if (error) throw new Error(`Falha ao carregar cache ${rota}: ${error.message}`);
  return (data ?? [])
    .filter((row) =>
      new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\d+$`).test(row.rota),
    )
    .sort((a, b) => Number(a.rota.slice(prefix.length)) - Number(b.rota.slice(prefix.length)))
    .flatMap((row) => (Array.isArray(row.data) ? row.data : []));
}

/**
 * Faz merge de payload incremental sobre o cache existente (por id).
 * Se o backend ainda não suporta `since`, `previous` costuma ser vazio.
 */
export function mergePayload(previous: any[] | null, incoming: any[]): any[] {
  if (!previous || previous.length === 0) return incoming;
  if (!incoming || incoming.length === 0) return previous;
  const keyOf = (r: any) => {
    const produto = r?.ID_PRODUTO ?? r?.id_produto ?? r?.CODPRODUTO ?? r?.codproduto;
    const classificacao =
      r?.CODPRODUTO_CLAS ??
      r?.COD_PRODUTO_CLAS ??
      r?.codproduto_clas ??
      r?.cod_produto_clas ??
      r?.CODPRODUTOCLAS ??
      r?.CLASSIFICACAO ??
      r?.classificacao;

    // Cada classificacao e uma variacao independente do produto. Manter ambas
    // na chave impede que uma atualizacao incremental descarte as demais.
    if (produto != null && classificacao != null) return `${produto}::${classificacao}`;

    return String(
      r?.ID ??
        r?.id ??
        r?.CODIGO ??
        r?.codigo ??
        r?.PARCEIRO ??
        r?.parceiro ??
        r?.ID_PARCEIRO ??
        produto ??
        JSON.stringify(r),
    );
  };
  const map = new Map<string, any>();
  for (const r of previous) map.set(keyOf(r), r);
  for (const r of incoming) map.set(keyOf(r), r);
  return Array.from(map.values());
}

// Helpers para rotas específicas — todas usam alias default do backend
export const api = {
  health: () => apiCall("/health", { logToDb: false }),
  operadores: () => apiCall<any[]>("/api/operadores"),
  parceiros: async () => {
    try {
      const result = await apiCall<any[]>("/api/parceiros");
      if (Array.isArray(result) && result.length > 0) return result;
    } catch {
      // Tenta o alias usado por versões antigas do middleware.
    }
    return apiCall<any[]>("/api/clientes");
  },
  parceirosPropriedade: () => apiCall<any[]>("/api/parceiros-propriedade"),
  clienteDiversos: () => apiCall<any[]>("/api/cliente-diversos"),
  estoque: () => apiCall<any[]>("/api/estoque"),
  formasPagamento: () => apiCall<any[]>("/api/formas-pagamento"),
  condicoesRecebimento: () => apiCall<any[]>("/api/condicoes-recebimento"),
  operacoes: () => apiCall<any[]>("/api/operacoes"),
  cidades: () => apiCall<any[]>("/api/cidades"),
};
