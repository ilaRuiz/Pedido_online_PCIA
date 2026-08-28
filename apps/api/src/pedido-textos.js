const LIMITE_LOCAL_ENTREGA = 200;
const LIMITE_OBS_PEDIDO = 2000;

function prepararTextosPedido(obsPedido, clienteDiversosObs, localEntrega) {
  for (const [campo, valor] of [['obs_pedido', obsPedido], ['dsc_local_entrega', localEntrega]]) {
    if (valor !== undefined && valor !== null && typeof valor !== 'string') {
      const error = new Error(`${campo} deve ser um texto.`);
      error.statusCode = 400;
      throw error;
    }
  }

  const observacoes = [obsPedido, clienteDiversosObs].filter(Boolean);
  const caracteresEntrega = Array.from(localEntrega || '');
  let entregaResumida = localEntrega;

  if (caracteresEntrega.length > LIMITE_LOCAL_ENTREGA) {
    // Preserve o endereco integral, pois o resumo pode omitir instrucoes de entrega.
    observacoes.push(`Local de entrega completo: ${localEntrega}`);
    entregaResumida = `${caracteresEntrega.slice(0, LIMITE_LOCAL_ENTREGA - 3).join('').trimEnd()}...`;
  }

  const observacaoFinal = observacoes.join('\n').trim() || null;
  const tamanhoObservacao = Array.from(observacaoFinal || '').length;
  if (tamanhoObservacao > LIMITE_OBS_PEDIDO) {
    const error = new Error(
      `OBS_PEDIDO excede o limite de ${LIMITE_OBS_PEDIDO} caracteres (total: ${tamanhoObservacao}), `
      + 'incluindo os dados do cliente diversos e o local de entrega completo. '
      + 'Reduza as observacoes ou os detalhes de entrega e tente novamente.'
    );
    error.statusCode = 400;
    throw error;
  }

  return { obsPedido: observacaoFinal, localEntrega: entregaResumida };
}

module.exports = { prepararTextosPedido };
