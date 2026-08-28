import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useDeferredValue, useMemo, useState } from "react";
import { Search, PlusCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  useEstoque,
  normalize,
  matchNormalizedTokens,
  produtoBusca,
  produtoId,
  produtoClassificacao,
  produtoNome,
  produtoDescricaoCompleta,
  produtoPreco,
  pick,
} from "@/lib/api-hooks";
import { ProdutoCard } from "@/components/pedido/produto-card";
import { usePedidoStore } from "@/stores/pedido-store";
import { createId } from "@/lib/utils";
import { produtoTemBaixa } from "@/lib/produto-disponibilidade";
import { toast } from "sonner";

export const Route = createFileRoute("/app/consulta")({
  component: ConsultaPage,
});

function ConsultaPage() {
  const [q, setQ] = useState("");
  const deferredQ = useDeferredValue(q);
  const estoqueQ = useEstoque();
  const navigate = useNavigate();
  const { novoRascunho, addItem } = usePedidoStore();

  const indexed = useMemo(() => {
    const list = estoqueQ.data ?? [];
    return list.map((p) => ({ item: p, search: normalize(produtoBusca(p)) }));
  }, [estoqueQ.data]);

  const filtered = useMemo(() => {
    const term = deferredQ.trim();
    if (!term) return [];
    const normalizedTerm = normalize(term);
    const isCodeSearch = /^[\d./-]+$/.test(term);
    const codeKeys = [
      "CODPRODUTO",
      "CODPRODUTO_CLAS",
      "CODPRODUTOCLAS",
      "ID_PRODUTO",
      "CODIGO",
      "CODBARRAS",
      "COD_BARRAS",
      "EAN",
      "GTIN",
      "REF_FABRICA",
      "REFFABRICA",
      "REF_PARALELA",
      "REFPARALELA",
      "REF_PAR",
      "REFPAR",
      "REFERENCIA_ORIGINAL",
      "REF_ORIGINAL",
      "REF_ORIG",
      "CODIGO_AUXILIAR",
      "COD_AUX",
      "AUXILIAR",
    ];

    const matches = indexed.filter(({ item, search }) => {
      if (!isCodeSearch) return matchNormalizedTokens(search, term);
      return codeKeys.some((key) => normalize(String(pick(item, key) ?? "")) === normalizedTerm);
    });

    return matches.slice(0, 100).map(({ item }) => item);
  }, [deferredQ, indexed]);

  function abrirPedidoCom(p: any) {
    if (produtoTemBaixa(p)) return toast.error("Produto baixado: não pode ser vendido.");
    const id = novoRascunho();
    addItem(id, {
      id: createId(),
      produtoId: produtoId(p),
      classificacao: produtoClassificacao(p),
      descricao: produtoDescricaoCompleta(p) || produtoNome(p),
      marca: String(pick(p, "MARCA", "marca") ?? ""),
      grupo: String(pick(p, "GRUPO", "grupo") ?? ""),
      unidade: String(pick(p, "UNIDADE", "unidade", "UN", "un") ?? "UN"),
      quantidade: 1,
      precoUnitario: produtoPreco(p),
      descontoPerc: 0,
      acrescimoPerc: 0,
      raw: p,
    });
    navigate({ to: "/app/pedidos/novo" });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Consulta rápida de preço</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              placeholder="Nome, marca, grupo, código, ref. fábrica, ref. paralela, cód. barras..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-9"
            />
          </div>
          {q.trim() && (
            <div className="mt-2 text-xs text-muted-foreground">
              {estoqueQ.data ? `${filtered.length} produto(s) encontrado(s)` : "Carregando..."}
            </div>
          )}
        </CardContent>
      </Card>

      {q.trim() && (
        <Card>
          <CardContent className="p-0">
            {estoqueQ.isLoading ? (
              <div className="p-6 text-sm text-muted-foreground">Carregando estoque...</div>
            ) : filtered.length === 0 ? (
              <div className="p-6 text-sm text-muted-foreground">Nenhum produto encontrado.</div>
            ) : (
              <ul className="divide-y">
                {filtered.map((p) => (
                  <li key={`${produtoId(p)}-${produtoClassificacao(p)}`}>
                    <ProdutoCard
                      produto={p}
                      actionSlot={
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-1 gap-1"
                          onClick={() => abrirPedidoCom(p)}
                        >
                          <PlusCircle className="h-4 w-4" /> Novo pedido
                        </Button>
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
