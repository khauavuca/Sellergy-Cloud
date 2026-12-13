// Ambiente de teste (homologacao) da nota fiscal: permissao por negocio.
//
// Loja de cliente nao ve nem usa homologacao: a configuracao ja nasce em producao,
// ela ativa e emite em
// producao. So a conta de testes da Sellergy (clientes.homologacaoFiscal)
// continua vendo o ambiente de teste, a nota de teste de R$ 1,00 e emitindo
// com a chave de homologacao.

const MENSAGEM = 'O ambiente de teste não está disponível para esta conta. Ative a nota fiscal para emitir.';

/** O negocio pode usar o ambiente de homologacao? */
async function homologacaoLiberada(clienteId, db = require('../prisma')) {
  if (!clienteId) return false;
  const c = await db.cliente.findUnique({ where: { id: clienteId }, select: { homologacaoFiscal: true } });
  return Boolean(c?.homologacaoFiscal);
}

/**
 * A configuracao pode emitir? Em producao sempre; em homologacao so com a
 * permissao. (Config "ativa" em homologacao so nasce de edicao manual antiga.)
 */
function podeEmitirNoAmbiente(config, liberada) {
  return config?.ambiente === 'PRODUCAO' || Boolean(liberada);
}

/** Pedido de troca de ambiente que o negocio nao pode fazer (voltar a homologacao). */
function trocaProibida(corpo = {}, atual = null, liberada = false) {
  if (liberada || corpo.ambiente === undefined) return false;
  return String(corpo.ambiente).toUpperCase() === 'HOMOLOGACAO' && atual?.ambiente === 'PRODUCAO';
}

module.exports = { homologacaoLiberada, podeEmitirNoAmbiente, trocaProibida, MENSAGEM };
