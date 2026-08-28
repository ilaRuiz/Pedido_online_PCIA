# Pedido Online

Projeto integrado com o **Delta Sales Hub** (site) e a **API Vendas Firebird**.
Um comando inicia os dois componentes. Telas, regras de pedidos, consultas SQL,
autenticacao, bancos DSS/BR e integracao com Supabase foram preservados.

As pastas de origem nao sao usadas para executar esta copia e nao foram editadas.
As dependencias tambem foram copiadas, sem links para os projetos antigos.

## Iniciar nesta maquina

Abra **Iniciar_Pedido_Online.bat** ou execute nesta pasta:

```powershell
npm.cmd run dev
```

Acesse **http://localhost:8080**. A API continua em **http://localhost:3000**.
O site pode levar alguns segundos para compilar no primeiro acesso.
Use **Ctrl+C** para encerrar os dois componentes.

**Antes de iniciar, encerre a API antiga se ela estiver rodando.** O inicializador
verifica as duas portas e recusa iniciar se alguma estiver ocupada; ele nao mata
processos existentes nem escolhe outra porta silenciosamente.

Execute somente uma instancia com sincronizacao central ativa para os mesmos
bancos/Supabase, mesmo que use portas diferentes. A API preserva os agendadores
de estoque e a sincronizacao automatica; iniciar o projeto pode atualizar esses
dados, exatamente como acontecia ao iniciar a API original.

## Requisitos e instalacao em outra maquina

- Node.js 22.18 ou superior (verificado com Node.js 24).
- Firebird acessivel e os bancos existentes configurados.
- Acesso ao mesmo projeto Supabase, com as tabelas e permissoes existentes.

```powershell
npm.cmd install
```

Esse comando instala as dependencias dos dois componentes usando seus respectivos
`package-lock.json`, sem combinar ou atualizar as versoes travadas.
Nesta maquina as dependencias ja estao copiadas; nao e necessario reinstalar.

Os arquivos locais com credenciais foram copiados nesta maquina e estao ignorados
pelo Git. Em uma instalacao nova, crie e preencha:

```powershell
Copy-Item apps/api/config.example.json apps/api/config.json
Copy-Item apps/web/.env.example apps/web/.env
```

Nao sobrescreva esses arquivos se ja estiverem preenchidos. Nunca publique senhas
ou chaves secretas em variaveis `VITE_`.

### Senha do ADM

Defina `ADM_PASSWORD` em `apps/web/.env`, apenas no servidor. Nesta maquina, a
senha existente foi preservada nesse arquivo local. O navegador envia a senha
digitada para `POST /auth/adm`; o servidor confere sem retornar o segredo.
Sem `ADM_PASSWORD`, o acesso ADM e recusado. Reinicie o projeto ao mudar o valor.
Nao use prefixo `VITE_` para essa variavel: a senha nao deve entrar no bundle.

Isso separa a senha do codigo publicado; nao substitui a autorizacao completa
das operacoes no backend. O modelo de sessao e as demais regras existentes foram
mantidos. Use apenas em rede confiavel e configure HTTPS para proteger senhas
em transito ao disponibilizar fora desse ambiente.

## Configuracao

| Arquivo | Uso |
| --- | --- |
| `pedido.config.json` | Porta e endereco de escuta do site (8080 / 0.0.0.0, rede local habilitada). |
| `apps/api/config.json` | Firebird, porta da API, agendadores e sincronizacao. |
| `apps/web/.env` | Variaveis do Supabase e senha ADM exclusiva do servidor. |

Na API, `catalogSync.envFile` aponta para `../web/.env`, dentro deste projeto.
Os arquivos de banco Firebird e o Supabase continuam externos; nenhum banco foi
copiado, migrado ou reinicializado. Eles sao os mesmos usados pelo produto atual.

### Acesso por outras maquinas

O site ja escuta na rede local (`web.host: 0.0.0.0`). Nesta maquina, o IP consultado
em 28/08/2026 e **192.168.15.54**. Em outro computador da mesma rede, acesse
**http://192.168.15.54:8080** depois de iniciar o projeto.

A API padrao usa automaticamente o mesmo IP ou nome usado para abrir o site,
na porta 3000. Configuracoes antigas com `localhost` ou `127.0.0.1` sao adaptadas
no navegador; URLs de APIs externas preenchidas explicitamente sao preservadas.
Nenhuma configuracao do Supabase e alterada por essa adaptacao.

Se o Windows bloquear o acesso, permita entrada TCP nas portas **8080 e 3000**
no Firewall para a rede local confiavel, limitando a regra a sub-rede local.
Nao desative o Firewall nem exponha essas portas no roteador para a Internet.
O ajuste do projeto nao modifica regras do Firewall do Windows.

Se o IP mudar, use o novo IP no navegador (consulte `ipconfig`); nao e necessario
alterar o codigo. Para manter o mesmo endereco, configure uma reserva DHCP no
roteador. O servidor deve permanecer ligado e as maquinas precisam ter acesso
entre si (redes Wi-Fi de visitantes podem isolar os dispositivos).

Depois de atualizar, reinicie o projeto. Para producao, gere novamente o build.
A configuracao salva manualmente no Supabase continua compartilhada com o sistema original.
Nao exponha a API diretamente a Internet sem controles de acesso adicionais.
Os atalhos de ngrok foram mantidos na API, mas nao sao iniciados automaticamente.

## Producao local

```powershell
npm.cmd run build
npm.cmd start
```

Ou, depois do build, abra **Iniciar_Producao.bat**. O build do site usa o servidor
Node do Nitro e fica em `apps/web/.output`. `npm start` inicia esse servidor e a
API juntos. Reexecute o build depois de alterar codigo ou variaveis do site.
Desenvolvimento e producao usam as mesmas portas e nao devem rodar ao mesmo tempo.

## Verificacao

```powershell
npm.cmd run check
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run test:web
npm.cmd run verify:sources
```

`check` valida arquivos, dependencias e portas sem iniciar servidores ou acessar
bancos. `test` executa as suites existentes e os testes do inicializador, com a
API isolada de Firebird e Supabase. Nao cria pedidos reais.
`test:web`, depois do build, verifica HTTP do site real em desenvolvimento e
producao (pagina de login, JavaScript, manifesto e icone), sem executar o
JavaScript no navegador e com fetch externo bloqueado no processo do servidor.

`verify:sources` compara SHA-256 dos arquivos de origem com o snapshot local da
copia. Requer as pastas originais e `.source-snapshot.json`; nao e necessario para
executar o produto. Logs, caches, dependencias e metadados de ferramentas estao
fora desse snapshot. Consulte `docs/integracao.md` para o escopo da verificacao.

## Estrutura

```text
Pedido_Online/
  apps/api/           API, SQL, testes e configuracao Firebird
  apps/web/           Site, imagens, testes e migracoes Supabase
  scripts/            Inicializador conjunto e auditoria das origens
  tests/              Testes da integracao local
  docs/               Registro da unificacao
  pedido.config.json  Configuracao do site local
  package.json        Comandos unificados
```

Os componentes mantem seus manifestos e arquivos de trava separados para
preservar as dependencias atuais. Isso e um unico projeto com dois processos:
o site e a API continuam separados internamente, como o produto exige.
