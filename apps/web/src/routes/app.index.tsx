import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Database, FileText, ListOrdered, Search, Settings } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useAuthStore } from "@/stores/auth-store";

export const Route = createFileRoute("/app/")({
  component: Home,
});

const tiles = [
  {
    to: "/app/pedidos/novo",
    icon: FileText,
    title: "Novo pedido",
    desc: "Lance um novo pedido de venda.",
  },
  { to: "/app/pedidos", icon: ListOrdered, title: "Pedidos", desc: "Consulte pedidos gravados." },
  {
    to: "/app/consulta",
    icon: Search,
    title: "Consulta preço",
    desc: "Pesquisa rápida de produtos.",
  },
];

function Home() {
  const session = useAuthStore((s) => s.session);
  const setFilial = useAuthStore((s) => s.setFilial);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Olá, {session?.nome}</h1>
        <p className="text-sm text-muted-foreground">O que vamos fazer agora?</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Database className="h-5 w-5 text-primary" /> Escolha a filial
          </CardTitle>
          <CardDescription>
            Produtos, parceiros e pedidos são separados. Você pode trocar de filial a qualquer
            momento voltando para esta tela.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {(["dss", "br"] as const).map((filial) => {
            const active = session?.filialCodigo === filial;
            return (
              <button
                key={filial}
                type="button"
                onClick={() => setFilial(filial)}
                className={`flex items-center justify-between rounded-lg border p-4 text-left transition-colors ${
                  active ? "border-primary bg-primary/10 text-primary" : "hover:border-primary/60"
                }`}
              >
                <span>
                  <span className="block text-lg font-bold uppercase">{filial}</span>
                  <span className="text-xs text-muted-foreground">Banco {filial.toUpperCase()}</span>
                </span>
                {active && <Check className="h-5 w-5" />}
              </button>
            );
          })}
        </CardContent>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
        {tiles.map((t) => (
          <Link key={t.to} to={t.to}>
            <Card className="h-full transition-all hover:border-primary hover:shadow-elegant">
              <CardHeader>
                <div className="mb-2 grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
                  <t.icon className="h-5 w-5" />
                </div>
                <CardTitle className="text-lg">{t.title}</CardTitle>
                <CardDescription>{t.desc}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
        {session?.isAdmin && (
          <Link to="/app/config">
            <Card className="h-full transition-all hover:border-primary hover:shadow-elegant">
              <CardHeader>
                <div className="mb-2 grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Settings className="h-5 w-5" />
                </div>
                <CardTitle className="text-lg">Configurações</CardTitle>
                <CardDescription>API, empresa, logs.</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        )}
      </div>
    </div>
  );
}
