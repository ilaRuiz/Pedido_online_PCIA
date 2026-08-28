import { format, addDays, addMonths } from "date-fns";

export function formatBRL(n: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    Number.isFinite(n) ? n : 0,
  );
}

export function formatDateBR(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return format(date, "dd/MM/yyyy");
}

// Tenta extrair os dias de parcelas da condição:
// - "30/60/90", "0-30-60", "30,60,90" → usa esses dias
// - "3X", "2 x" → gera N parcelas usando INTERVALO (default 30) e ENTRADA
// - qualquer número isolado como fallback
export function parseDiasCondicao(c: any): number[] {
  if (!c) return [0];
  const getNumber = (...keys: string[]) => {
    for (const key of keys) {
      const value = c[key] ?? c[key.toUpperCase()] ?? c[key.toLowerCase()];
      if (value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))) {
        return Number(value);
      }
    }
    return undefined;
  };
  const quantidade = getNumber(
    "QTDPARCELAS",
    "QTDEPARCELAS",
    "QTD_PARCELAS",
    "QTD_PARC",
    "NUMPARCELAS",
    "NUM_PARCELAS",
    "N parcelas",
    "PARCELAS",
  );
  const intervalo = getNumber(
    "INTERVALO",
    "DIASINTERVALO",
    "DIAS_INTERVALO",
    "PRAZO",
    "PRAZOENTREPARCELAS",
    "PRAZO_ENTRE_PARCELAS",
    "PRAZOPARCELA",
  );
  const primeira = getNumber("DIASPRIMEIRA", "DIAS_PRIMEIRA", "PRIMEIRAPARCELA", "PRIMEIRA_PARCELA");
  if (quantidade && quantidade > 0 && intervalo !== undefined) {
    const primeiroPrazo = primeira ?? intervalo;
    return Array.from({ length: Math.floor(quantidade) }, (_, i) => primeiroPrazo + i * intervalo);
  }
  const prazosCadastrados = c.PRAZOS ?? c.prazos ?? c.PRAZO_PARCELAS ?? c.prazo_parcelas;
  if (typeof prazosCadastrados === "string") {
    const prazos = prazosCadastrados
      .split(/[\/\-,;]/)
      .map((value: string) => Number(value.trim()))
      .filter((value: number) => Number.isFinite(value) && value >= 0 && value < 3650);
    if (prazos.length > 0) return prazos;
  }
  const desc = String(
    c.DSCCONDREC ??
      c.dsccondrec ??
      c.DESCRICAO ??
      c.descricao ??
      c.NOME ??
      c.nome ??
      c.DIAS ??
      c.dias ??
      "",
  );

  const seqMatch = desc.match(/\d+(?:\s*[\/,\-]\s*\d+)+/);
  if (seqMatch) {
    const arr = seqMatch[0]
      .split(/[\/,\-]/)
      .map((n) => parseInt(n.trim(), 10))
      .filter((n) => !isNaN(n) && n < 3650);
    if (arr.length > 0) return arr;
  }

  const nxMatch = desc.match(/(\d+)\s*x/i);
  if (nxMatch) {
    const n = Math.max(1, parseInt(nxMatch[1], 10));
    const intervalo = Number(
      c.INTERVALO ?? c.intervalo ?? c.DIAS_INTERVALO ?? c.PRAZO ?? c.prazo ?? 30,
    );
    const entradaRaw = c.ENTRADA ?? c.entrada ?? c.PRIMEIRA_PARCELA ?? c.DIAS_PRIMEIRA;
    const entrada =
      entradaRaw !== null && entradaRaw !== undefined && entradaRaw !== ""
        ? Number(entradaRaw)
        : intervalo;
    return Array.from({ length: n }, (_, i) => entrada + i * intervalo);
  }

  const nums = desc.match(/\d+/g);
  if (nums && nums.length > 0) {
    const arr = nums.map((n) => parseInt(n, 10)).filter((n) => !isNaN(n) && n < 3650);
    if (arr.length > 0) return arr;
  }
  return [0];
}

export interface Parcela {
  numero: number;
  dias: number;
  vencimento: string;
  valor: number;
}

function numeroCampo(c: any, ...keys: string[]) {
  for (const key of keys) {
    const value = c?.[key] ?? c?.[key.toUpperCase()] ?? c?.[key.toLowerCase()];
    if (value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
  }
  return undefined;
}

export interface RegraParcelas {
  dias: number[];
  mesmoDiaMes: boolean;
  entradaValor: number;
}

export function regraParcelasCondicao(c: any): RegraParcelas {
  const quantidade = numeroCampo(c, "PARCELAS");
  const intervalo = numeroCampo(c, "INTDIAS_FIXO");
  const entrada = numeroCampo(c, "ENTRADA") ?? 0;
  const mesmoDiaRaw = c?.VENCTO_MESMODIA ?? c?.vencto_mesmodia ?? c?.VENCTO_MESMO_DIA;
  const mesmoDiaMes = [true, 1, "1", "S", "s", "SIM", "sim", "Y", "y", "TRUE", "true"].includes(
    mesmoDiaRaw,
  );
  if (quantidade && quantidade > 0 && intervalo !== undefined) {
    const n = Math.floor(quantidade);
    const dias = Array.from({ length: n }, (_, i) =>
      entrada > 0 && i === 0 ? 0 : intervalo * (entrada > 0 ? i : i + 1),
    );
    return { dias, mesmoDiaMes, entradaValor: entrada > 0 ? entrada : 0 };
  }
  return { dias: parseDiasCondicao(c), mesmoDiaMes, entradaValor: 0 };
}

export function simularParcelas(
  total: number,
  dias: number[],
  base = new Date(),
  mesmoDiaMes = false,
  entradaValor = 0,
): Parcela[] {
  const diasValidos = (dias && dias.length > 0 ? dias : [0]).map((d) =>
    Number.isFinite(d) ? d : 0,
  );
  const n = diasValidos.length;
  const temEntrada = entradaValor > 0 && diasValidos[0] === 0 && n > 1;
  const valor = Math.round(((total - (temEntrada ? entradaValor : 0)) / (temEntrada ? n - 1 : n)) * 100) / 100;
  const parcelas: Parcela[] = [];
  let somaParciais = 0;
  const baseValida = base instanceof Date && !isNaN(base.getTime()) ? base : new Date();
  for (let i = 0; i < n; i++) {
    const isLast = i === n - 1;
    const v = temEntrada && i === 0 ? entradaValor : isLast ? Math.round((total - somaParciais) * 100) / 100 : valor;
    somaParciais += v;
    const venc =
      mesmoDiaMes && diasValidos[i] > 0
        ? addMonths(baseValida, Math.round(diasValidos[i] / 30))
        : addDays(baseValida, diasValidos[i]);
    parcelas.push({
      numero: i + 1,
      dias: diasValidos[i],
      vencimento: isNaN(venc.getTime()) ? "" : format(venc, "dd/MM/yyyy"),
      valor: v,
    });
  }
  return parcelas;
}
