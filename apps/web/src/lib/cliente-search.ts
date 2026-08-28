/** Ignora a pontuação de CPF/CNPJ sem juntar números de campos ou palavras diferentes. */
export function normalizeClienteBusca(value: string): string {
  return value.replace(/(?<=\d)[./-](?=\d)/g, "");
}
