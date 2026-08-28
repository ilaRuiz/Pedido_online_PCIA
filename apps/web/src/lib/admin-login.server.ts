import { createHash, timingSafeEqual } from "node:crypto";

function reply(status: number, body: { ok: boolean; error?: string }) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

// Imported exclusively by the server entry, never by a browser module.
export async function handleAdminLogin(request: Request, password = process.env.ADM_PASSWORD) {
  if (request.method !== "POST") return reply(405, { ok: false, error: "Método não permitido" });
  if (!password) return reply(503, { ok: false, error: "Acesso ADM não configurado no servidor" });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return reply(415, { ok: false, error: "Envie os dados em JSON" });
  }

  let data: unknown;
  try {
    data = await request.json();
  } catch {
    return reply(400, { ok: false, error: "Dados inválidos" });
  }
  const input = data && typeof data === "object" ? (data as { senha?: unknown }).senha : undefined;
  if (typeof input !== "string" || input.length > 1024) {
    return reply(400, { ok: false, error: "Dados inválidos" });
  }
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!input || !timingSafeEqual(digest(input), digest(password))) {
    return reply(401, { ok: false, error: "Senha do ADM incorreta" });
  }
  return reply(200, { ok: true });
}
