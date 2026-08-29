# API Vendas Firebird

Middleware Node.js para disponibilizar consultas do banco Firebird em REST.

## Configuracao

Edite o arquivo `config.json`:

- `server.port`: porta da API.
- `firebird.defaultDatabase`: alias usado quando a rota nao informa banco.
- `firebird.databases`: lista de bancos Firebird disponiveis.
- `schedulers`: lista de processamentos automaticos; cada item deve informar o
  `databaseAlias` do banco que recebera o comando.
- `schedulers[].intervalMs`: intervalo do processamento automatico.
- `schedulers[].runOnStart`: executa tambem ao iniciar, antes do primeiro intervalo.
- `schedulers[].sql`: comando SQL executado pelo timer.
- `schedulers[].procedureSql`: nome antigo, mantido para compatibilidade com as
  procedures ja configuradas.

Exemplo para adicionar outro banco:

```json
{
  "alias": "filial2",
  "host": "127.0.0.1",
  "port": 3050,
  "database": "D:\\Dados\\Filial2.FDB",
  "user": "SYSDBA",
  "password": "masterkey",
  "lowercase_keys": false,
  "role": null,
  "pageSize": 4096
}
```

## Instalar e executar

```bash
npm install
npm start
```

No PowerShell desta maquina, se `npm` for bloqueado pela politica de scripts, use:

```powershell
npm.cmd install
npm.cmd start
```

### Porta ja em uso (EADDRINUSE)

Esse erro indica que outro processo ja esta usando a porta configurada (3000 por
padrao). Abra `http://localhost:3000/health`: se a API responder com `status: ok`,
ela ja esta rodando e nao precisa ser iniciada novamente.

Para reiniciar, pressione `Ctrl+C` na janela da instancia anterior e depois rode
`npm.cmd start`. Se outro programa estiver usando essa porta, altere `server.port`
no `config.json` e ajuste tambem a URL dos clientes e a porta do tunel, se utilizado.
A API so inicia os agendadores e a sincronizacao automatica depois de abrir a porta.

## Rotas

As rotas sem alias usam o banco padrao configurado em
`firebird.defaultDatabase` (atualmente, `dss`). Para escolher o banco
explicitamente, use `dss` ou `br` logo depois de `/api`.

- `GET /health`
- `GET /api`
- `GET /api/databases`

Consultas no DSS:

- `GET /api/dss/estoque`
- `GET /api/dss/operadores`
- `GET /api/dss/parceiros`
- `GET /api/dss/parceiros-propriedade`
- `GET /api/dss/cliente-diversos`
- `GET /api/dss/formas-pagamento`
- `GET /api/dss/condicoes-recebimento`
- `GET /api/dss/operacoes`
- `GET /api/dss/cidades`

Consultas no BR:

- `GET /api/br/estoque`
- `GET /api/br/operadores`
- `GET /api/br/parceiros`
- `GET /api/br/parceiros-propriedade`
- `GET /api/br/cliente-diversos`
- `GET /api/br/formas-pagamento`
- `GET /api/br/condicoes-recebimento`
- `GET /api/br/operacoes`
- `GET /api/br/cidades`

As rotas de estoque e parceiros aceitam o parametro opcional `data` no
formato `AAAA-MM-DD`. Quando informado, retornam somente registros atualizados
na data indicada ou depois dela. Sem o parametro, continuam retornando todos
os registros disponiveis na consulta.

Exemplos:

```text
GET /api/dss/estoque?data=2026-08-25
GET /api/br/parceiros?data=2026-08-25
```

Gravacao:

- `POST /api/dss/parceiros` e `POST /api/br/parceiros` localizam o próximo código com `COALESCE(MAX(PARCEIRO), 0) + 1` e gravam os campos da tabela `PARCEIROS` no banco escolhido.
- `POST /api/dss/pedidos` e `POST /api/br/pedidos` geram o `PEDIDO_ID` com `GEN_PEDIDO_VENDA` e gravam `itens` e `parcelas` em uma unica transacao nas tabelas `PEDIDOS`, `PEDIDOS_ITENS` e `PEDIDOS_PARCELAS` do banco escolhido.

Tambem estao disponiveis `POST /api/parceiros` e `POST /api/pedidos`, que usam o banco padrao (`dss`).

Exemplo de cadastro de parceiro:

```json
{
  "razao_social": "Empresa Exemplo LTDA",
  "fantasia": "Empresa Exemplo",
  "codcidade": 1,
  "codfilial_cadastro": 1,
  "pessoa_fj": "J",
  "cnpj": "00.000.000/0001-00",
  "cpf": null,
  "email": "cliente@exemplo.com.br",
  "telefone": "6533334444",
  "celular": "65999998888",
  "endereco": "Rua Exemplo",
  "numero": "100",
  "bairro": "Centro",
  "uf": "MT",
  "cep": "78000000",
  "idn_cliente": "S",
  "idn_fornecedor": "N"
}
```

O campo `parceiro` não deve ser enviado: ele é gerado pela API. A API também preenche automaticamente `IDNSALDOSCC`, `IDN_PRECO_CUSTO_OUTRAS_SAIDAS`, `COD_EXIGIBILIDADEISS`, `ATIVO` e `DATA_CADASTRO`.

Exemplo de pedido (os nomes devem corresponder as colunas do seu banco):

```json
{
  "parceiro": 25,
  "data_pedido": "2026-07-20",
  "vendedor": 1,
  "codcondrec": 1,
  "codoper": 1,
  "forma": 1,
  "operador": 1,
  "codfilial": 1,
  "valor_frete": 5.00,
  "valor_bruto": 26.00,
  "valor_liquido": 26.00,
  "obs_pedido": "Pedido via e-commerce",
  "contato_nome": "Maria Silva",
  "contato_email": "maria@exemplo.com.br",
  "contato_telefone": "65999998888",
  "dsc_local_entrega": "Rua Exemplo, 100, Centro, Cuiaba/MT",
  "cpf_cnpj_parceiro": "12345678901",
  "itens": [{
    "item": 1, "codproduto": 8, "codproduto_clas": 1,
    "qtd_pedido": 2, "preco": 10.50, "valor_bruto": 21.00,
    "valor_acrescimo": 0, "valor_desconto": 0, "valor_liquido": 21.00,
    "descricao_unmed": "UN", "und_medida": "UN", "qtd_unmed": 1,
    "obs_item": ""
  }],
  "parcelas": [{
    "parcela": 1, "data_vencimento": "2026-08-20", "valor": 21.00, "forma": 1
  }]
}
```

No pedido, `contato_nome`, `contato_email`, `contato_telefone` e
`dsc_local_entrega` sao gravados nas respectivas colunas de `PEDIDOS`.
`cpf_cnpj_parceiro` e gravado junto ao texto de `OBS_PEDIDO`, sem exigir uma
coluna adicional no banco. Esses campos sao opcionais.

`dsc_local_entrega` aceita ate 200 caracteres. Quando o texto ultrapassa esse
limite, a API grava um resumo de ate 200 caracteres, terminado em `...`, e
acrescenta o texto completo em `OBS_PEDIDO`, com o rotulo
`Local de entrega completo:`. As observacoes existentes e os dados do cliente
diversos sao preservados. Se o texto final de `OBS_PEDIDO` ultrapassar 2.000
caracteres, a API retorna HTTP 400 com uma mensagem explicativa antes de gerar
o numero ou gravar o pedido, sem descartar informacoes. Essa regra vale para
pedidos de qualquer cliente, tanto no DSS quanto no BR.

Para executar os testes locais, sem gravar pedidos no banco: `npm.cmd test`.

`codfilial` e obrigatorio no pedido e deve existir na tabela `FILIAIS` do banco
selecionado pela rota. A API aceita um inteiro positivo ou seu texto numerico
e valida o cadastro antes de gerar o numero do pedido. Filial ausente,
invalida ou inexistente retorna HTTP 400, sem gravar pedido, itens ou parcelas.
O alias do banco nao e o codigo da filial: por exemplo, `/api/br/pedidos`
seleciona o banco BR, mas nao implica `codfilial = 2`. No cadastro BR verificado
em 27/08/2026, a filial existente e a de codigo 1.

`valor_frete`, `valor_bruto`, `valor_liquido`, `preco`, `valor_acrescimo` e `valor_desconto` devem ser enviados como valores monetários em reais, preferencialmente como número JSON (por exemplo, `1.50`), e não como percentual. A API também aceita texto no formato `"1,50"` e converte para número antes de gravar. Campos vazios ou ausentes de valores monetários são tratados como zero; valores inválidos retornam HTTP 400.

Use sempre o alias no caminho quando quiser garantir o destino da gravacao,
por exemplo `POST /api/dss/pedidos` ou `POST /api/br/pedidos`.

Resposta de sucesso do cadastro de parceiro:

```json
{
  "message": "Parceiro gravado com sucesso.",
  "parceiro": 12345
}
```

As consultas sao lidas dos arquivos da pasta `SQL_Consultas` quando a API inicia. Ao alterar algum SQL, reinicie a aplicacao.

## Timer

Por padrao a aplicacao executa a cada 1 minuto:

```sql
EXECUTE PROCEDURE X_PROCESSA_ESTOQUE_PENDENTE(50)
```

Altere `schedulers[n].enabled` para `false` se quiser desligar temporariamente
o agendador de um banco.
