# Sincronização central de catálogos

A API Vendas é o único executor da sincronização de parceiros e estoque para
os bancos DSS e BR. Não depende de operadores conectados. A máquina da API deve
permanecer ligada, com o Firebird disponível e acesso ao Supabase.

## Funcionamento

- Executa ao iniciar a API e a cada 300.000 ms (5 minutos).
- Percorre parceiros e estoque de DSS e BR. Uma falha não cancela os próximos cadastros.
- Não sobrepõe ciclos automáticos. Uma solicitação manual para um cadastro já em
  execução recebe HTTP 409, sem criar uma fila de execuções repetidas.
- O marco da atualização fica salvo no Supabase por banco/cadastro, usando o início
  da consulta no fuso `America/Cuiaba`. Uma data manual posterior não pula períodos pendentes.
- O estoque é conferido por completo a cada ciclo, removendo produtos baixados ou
  excluídos mesmo quando o ERP não atualiza o campo de última alteração. Sem mudança
  nos dados, os lotes não são regravados. Para parceiros, a primeira carga e a primeira
  execução do dia são completas; as demais são incrementais.
- A consulta de estoque exige ausência de baixa em `PRODUTOS.DTABAIXA`,
  `PRODUTOS_CLAS.DATA_BAIXA` e `X_ESTOQUE.DATA_BAIXA`. O site também filtra os campos
  de baixa presentes no cache. A API valida a baixa diretamente no Firebird antes
  de gerar o número do pedido, bloqueando também rascunhos e abas antigas.
- Os lotes são enviados para uma nova versão antes da publicação. Só depois de
  todos os lotes confirmados é atualizado o ponteiro da versão publicada.
- O último cache publicado continua disponível se a nova carga falhar.
- Os navegadores consultam os identificadores das versões a cada minuto; só
  recarregam as listas quando a versão muda. Não escrevem parceiros ou estoque.

## API Vendas

Implementação em `apps/api/src/catalog-sync.js`, `catalog-store.js` e
`catalog-runtime.js`, ligada ao `src/server.js`.

Configuração em `apps/api/config.json` (arquivo local, não versionado):

```json
{
  "catalogSync": {
    "enabled": true,
    "databaseAliases": ["dss", "br"],
    "intervalMs": 300000,
    "timeZone": "America/Cuiaba",
    "envFile": "../web/.env"
  }
}
```

`envFile` é relativo à pasta da API. O ambiente do processo tem precedência.
São aceitos `SUPABASE_URL`/`VITE_SUPABASE_URL` e chave de servidor ou a chave
publicável já usada pelo projeto. Nenhuma chave é enviada em respostas ou logs.
A configuração atual reaproveita as permissões existentes das tabelas; esta
alteração não modifica RLS. Se essas permissões forem restringidas no futuro,
configure uma chave exclusiva do servidor, nunca uma chave secreta com prefixo `VITE_`.

Execute apenas **uma instância designada da API** como sincronizadora. A trava é
do processo; não habilite `catalogSync` em outras máquinas apontando ao mesmo
Supabase sem implementar uma trava distribuída.

O agendador Firebird existente de `X_PROCESSA_ESTOQUE_PENDENTE(50)` continua
independente, a cada minuto, nos dois bancos.

## Consulta e operação manual

- `GET /sync/catalog`: configuração ativa, execução em andamento e resultado por cadastro.
- `POST /sync/catalog/dss/parceiros` (também `br` e `estoque`): solicita sincronização
  ao executor central. Corpo opcional: `{ "data": "2026-08-28", "full": false }`.
- `{ "full": true }` pede reconciliação completa.
- As rotas preservam o modelo de acesso da API local existente. Não exponha a API
  diretamente à Internet sem autenticação e controle de rede.
- `sync_logs` identifica estas operações com `method = SYNC` e
  `operador = api:catalog-sync`. O sucesso é registrado após publicar o cache.
- Na interface: **Configurações → Sincronizações** mostra o estado da rotina central.

## Cache e transição

O ponteiro fica em `api_cache.rota = /api/<cadastro>::filial:<banco>:central:meta`.
Os lotes usam `:central:<versão>:<índice>`. O leitor valida presença e contagem dos
lotes, sem misturar versões. A limpeza preserva a versão atual, a anterior e lotes
criados nas últimas 24 horas.

As chaves antigas `:cache:` são apenas fallback de leitura até a primeira carga
central. Abas antigas não sobrescrevem a nova área `:central:`. É necessário
**recarregar o sistema em todos os PCs** após publicar esta versão, para encerrar
os agendamentos que ainda estejam na memória das abas antigas.

## Verificação

No aplicativo: `node --test tests/*.test.mjs`, `npm run build` e
`npx tsc --noEmit`. Na API: `npm test`.

Após reiniciar a API, confira `GET /sync/catalog` e os quatro resultados de
`sync_logs`. Não reenvie pedidos de venda para testar o sincronizador: ele apenas
lê o Firebird e atualiza os catálogos no Supabase.
