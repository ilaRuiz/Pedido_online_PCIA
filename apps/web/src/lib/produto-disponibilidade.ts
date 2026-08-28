const CAMPOS_BAIXA = new Set([
  "databaixa",
  "dtabaixa",
  "databaixaproduto",
  "databaixaclassificacao",
  "databaixaestoque",
]);

/** Any populated baixa field blocks sale; do not depend on its date format. */
export function produtoTemBaixa(produto: unknown): boolean {
  if (!produto || typeof produto !== "object") return false;
  return Object.entries(produto).some(
    ([key, value]) =>
      CAMPOS_BAIXA.has(key.replace(/_/g, "").toLowerCase()) &&
      value != null &&
      String(value).trim() !== "",
  );
}
