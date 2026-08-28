# Registro da integracao — 28/08/2026

## Preparacao para publicacao

A senha ADM foi preservada em `apps/web/.env`, na variavel `ADM_PASSWORD`, sem
prefixo `VITE_`. A validacao ocorre no servidor, em `POST /auth/adm`, sem incluir
o segredo no codigo do navegador. A alteracao nao muda a senha utilizada nesta
maquina nem o modelo de sessao das demais operacoes. O commit inicial ainda nao
publicado foi substituido para impedir que a senha permanecesse no historico
enviado ao GitHub. Os projetos de origem continuam intactos.

## Registro da copia inicial

> Este registro descreve a copia inicial. Em seguida foi habilitado acesso pela
> rede local: `pedido.config.json` passou a usar `0.0.0.0`, e o cliente da API passou
> a adaptar URLs loopback ao hostname do site. Esses ajustes foram feitos somente
> na copia integrada; as pastas originais continuam sem alteracoes. Veja o README.

## Origens e destino

- API: `C:\Users\Willian Ruiz\Documents\API_Vendas`.
- Site: `C:\Users\Willian Ruiz\Documents\Delta Sales Hub`.
- Copia integrada: `C:\Users\Willian Ruiz\Documents\ChatGPT\Pedido_Online`.

O caminho informado `Documents\API\_Vendas` nao existia; foi localizada a pasta
`Documents\API_Vendas`, que contem a API usada pelo site.

Foram copiados 163 arquivos de projeto: 32 da API e 131 do site. As dependencias
instaladas foram copiadas separadamente. Nao foram usados links simbolicos ou
junctions para reutilizar as origens. Historico Git, configuracoes de agentes,
logs, caches e builds antigos nao foram copiados.

## Preservacao do produto

158 dos 163 arquivos copiados permanecem identicos byte a byte. Todos os arquivos
em `src`, imagens, arquivos publicos, testes originais, consultas SQL, migracoes,
manifestos de dependencias e arquivos de trava foram preservados.

Somente estes cinco arquivos copiados foram ajustados:

| Arquivo | Alteracao |
| --- | --- |
| `apps/api/config.json` | `catalogSync.envFile` agora usa `../web/.env`. |
| `apps/api/Executavel_API.bat` | Caminho relativo a sua propria pasta, sem abrir outro PowerShell. |
| `apps/web/Executavel_API.bat` | Caminho relativo e correcao do comando de desenvolvimento, porta 8080. |
| `apps/web/vite.config.ts` | Build Nitro com preset `node-server`, para producao local. |
| `apps/web/docs/sincronizacao-central.md` | Referencias atualizadas para a estrutura integrada. |

Os novos arquivos na raiz oferecem instalacao, inicializacao, testes e verificacao
conjuntos. Site e API mantem processos e dependencias separados dentro do mesmo
projeto, preservando o ambiente de cada componente.

Os arquivos `.env` e `config.json` reais foram copiados apenas para uso local e
continuam ignorados pelo Git. O exemplo da configuracao Firebird nao inclui as
credenciais copiadas.

## Verificacoes executadas

| Verificacao | Resultado |
| --- | --- |
| SHA-256 nas origens antes/depois | 163 arquivos identicos ao snapshot. |
| Testes originais da API | 31 aprovados. |
| Testes originais do site | 25 aprovados. |
| Testes do inicializador | 4 aprovados: configuracao, porta ocupada, inicio/parada conjuntos e falha de componente. |
| HTTP do site real | 2 aprovados: desenvolvimento e producao; login, JavaScript, manifesto e icone. |
| TypeScript | `npm run typecheck` aprovado. |
| Build de producao | `npm run build` aprovado; `apps/web/.output/server/index.mjs` gerado. |
| Preflight da maquina | Detectou porta 3000 ocupada e impediu inicio duplicado. |
| Arquivos sensiveis | Configuracao, `.env`, snapshot, dependencias e build ignorados pelo Git. |

O primeiro build esbarrou na permissao de `readlink` do sandbox no Windows. A
mesma compilacao, autorizada fora do sandbox, concluiu sem mudar codigo adicional.
O aviso existente sobre `vite-tsconfig-paths` nao impediu a compilacao.

Os testes do inicializador abrem a API Express real copiada em portas temporarias,
desabilitando seus agendadores e bloqueando acesso a Firebird e fetch externo no
processo de teste. O servidor web nesses testes e uma fixture explicita. Os testes
HTTP separados abrem o site real, em ambos os modos, sem executar JavaScript no
navegador e bloqueando fetch externo no servidor.

Nao foi realizada validacao visual no navegador, autenticacao de operador nem
gravacao de pedido em banco real. Nenhuma migracao, procedure de estoque ou
sincronizacao com Supabase foi disparada pela verificacao. O produto usa os mesmos
bancos externos ao iniciar normalmente; esses bancos nao foram duplicados.

## Troca para a copia integrada

1. Encerre manualmente as instancias antigas que ocupam as portas 3000 e 8080.
2. Garanta que nao haja outra API sincronizando os mesmos catalogos, mesmo em outra porta.
3. Abra `Iniciar_Pedido_Online.bat`, ou use `npm.cmd start` para o build de producao ja gerado.
4. Acesse `http://localhost:8080`. Os dados e as configuracoes do Supabase permanecem os mesmos.

Nao e necessario remover ou mover as pastas de origem. Para voltar a elas, encerre
o projeto integrado com Ctrl+C e inicie os projetos antigos pelos procedimentos
anteriores, sem manter sincronizadores duplicados.
