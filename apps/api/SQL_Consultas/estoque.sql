SELECT
    xe.codproduto,
    xe.codproduto_clas,
    xe.dscproduto,
    xe.dscproduto_clas,
    xe.qtd_estoque,
    xe.preco_custo,
    xe.preco_venda,
    xe.codgrupo,
    xe.dscagrupamento,
    xe.und_medida,
    xe.marca,
    xe.cod_ncm,
    xe.ref_fabrica,
    xe.codbarras,
    xe.estoque_minimo,
    xe.localizacao,
    xe.ref_paralela,
    xe.data_atualizacao,
    xe.data_baixa,
    p.dtabaixa AS data_baixa_produto,
    pc.data_baixa AS data_baixa_classificacao
FROM x_estoque xe
JOIN produtos p ON p.codproduto = xe.codproduto
JOIN produtos_clas pc ON pc.codproduto = xe.codproduto
    AND pc.codproduto_clas = xe.codproduto_clas
WHERE xe.data_baixa IS NULL
  AND p.dtabaixa IS NULL
  AND pc.data_baixa IS NULL;
