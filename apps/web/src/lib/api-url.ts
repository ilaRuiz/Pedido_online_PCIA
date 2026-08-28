const LEGACY_NGROK_URL = "https://proactive-unnoticed-outfit.ngrok-free.dev";

function browserHostname(): string {
  return typeof window === "undefined" ? "localhost" : window.location.hostname;
}

function isLoopback(hostname: string): boolean {
  return /^(localhost|127(?:\.\d{1,3}){3}|\[?::1\]?|0\.0\.0\.0)$/i.test(hostname);
}

export function getDefaultApiBaseUrl(hostname = browserHostname()): string {
  const host = hostname.includes(":") && !hostname.startsWith("[") ? `[${hostname}]` : hostname;
  return `http://${host}:3000`;
}

export function normalizeApiBaseUrl(
  url: string | null | undefined,
  hostname = browserHostname(),
): string {
  const normalized = (url ?? "").trim().replace(/\/+$/, "");
  if (!normalized || normalized === LEGACY_NGROK_URL) return getDefaultApiBaseUrl(hostname);

  // Configuracoes antigas usam localhost. Em outro PC, a API esta no servidor
  // que entregou o site, nao na maquina do operador. Nao altera o Supabase.
  try {
    const configured = new URL(normalized);
    if (["http:", "https:"].includes(configured.protocol)
      && isLoopback(configured.hostname) && !isLoopback(hostname)) {
      configured.hostname = hostname;
      return configured.href.replace(/\/+$/, "");
    }
  } catch {
    // Mantem o comportamento anterior para valores preenchidos manualmente.
  }
  return normalized;
}
