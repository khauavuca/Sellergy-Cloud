// Estorno de uma cobranca paga, pedido pelo dono na tela de Pagamentos.
//
// Regra: o botao so DEVOLVE O DINHEIRO. Ele nao cancela venda, pedido, pacote
// nem horario, porque cada um ja tem o seu cancelamento (que devolve estoque,
// tira do caixa, libera a vaga). Entao:
//   - o que a cobranca pagou precisa estar desfeito antes (venda cancelada,
//     pedido cancelado, pacote cancelado, horario cancelado); se nao estiver,
//     a resposta diz onde cancelar;
//   - pagamento em dobro (outra cobranca paga da mesma venda/pedido/pacote)
//     pode ser devolvido direto: o que foi vendido continua valendo;
//   - cobranca avulsa, ou cuja origem nao existe mais, devolve direto;
//   - sinal de horario cancelado segue o mesmo caminho do botao da Agenda
//     (agenda/sinal.devolverSinalPago), com historico e aviso para a cliente.

const ONDE = {
  VENDA: 'Cancele a venda em Vendas antes de devolver o dinheiro: é o cancelamento que devolve o estoque e tira o valor do caixa.',
  PEDIDO: 'Cancele o pedido antes de devolver o dinheiro. Se ele já virou venda, cancele a venda em Vendas.',
  PACOTE: 'Cancele o pacote em Pacotes antes de devolver o dinheiro, para as sessões deixarem de valer.',
  AGENDAMENTO: 'Cancele o horário na Agenda antes de devolver o sinal.',
  CONCLUIDO: 'O atendimento já foi concluído e o sinal entrou no valor. Para devolver, cancele a venda em Vendas.',
};

/**
 * Decide, sem tocar em nada, se a cobranca pode ser estornada agora.
 * @param {Object} p
 * @param {Object} p.cobranca
 * @param {string|null} p.provedorAtual  provedor ativo do negocio (null = nenhum)
 * @param {Object|null} p.origem         venda/pedido/pacote/horario que ela pagou (null = nao existe)
 * @param {boolean} p.emDobro            existe outra cobranca paga da mesma origem
 * @returns {{pode:boolean, modo?:'SINAL'|'DIRETO', codigo?:string, motivo?:string}}
 */
function situacaoDoEstorno({ cobranca, provedorAtual = null, origem = null, emDobro = false }) {
  const nao = (codigo, motivo) => ({ pode: false, codigo, motivo });
  if (!cobranca) return nao('NAO_ENCONTRADA', 'Cobrança não encontrada.');
  if (cobranca.status === 'ESTORNADO') return nao('JA_ESTORNADA', 'Essa cobrança já foi estornada.');
  if (cobranca.status !== 'PAGO') return nao('NAO_PAGA', 'Só dá para estornar cobrança paga.');
  if (!cobranca.provedorCobrancaId) return nao('SEM_PROVEDOR', 'Essa cobrança não tem registro no provedor de pagamento. Devolva o valor pelo seu banco.');
  if (!provedorAtual) return nao('SEM_CONTA', 'A conta de pagamento não está conectada. Conecte em Configurações › Integrações ou devolva o valor pelo seu banco.');
  if (provedorAtual !== cobranca.provedor) return nao('PROVEDOR_MUDOU', 'Essa cobrança foi feita em outro provedor de pagamento. Devolva o valor direto na conta daquele provedor.');

  if (cobranca.origem === 'AGENDAMENTO' && origem && origem.sinalStatus === 'PAGO' && origem.sinalCobrancaId === cobranca.id) {
    if (origem.status === 'COMPLETED') return nao('JA_CONCLUIDO', ONDE.CONCLUIDO);
    if (origem.status !== 'CANCELED') return nao('ORIGEM_ATIVA', ONDE.AGENDAMENTO);
    return { pode: true, modo: 'SINAL' };
  }
  if (!origem || emDobro) return { pode: true, modo: 'DIRETO' };
  if (cobranca.origem === 'VENDA' && !['CANCELLED', 'REFUNDED'].includes(origem.status)) return nao('ORIGEM_ATIVA', ONDE.VENDA);
  if (cobranca.origem === 'PEDIDO' && origem.status !== 'CANCELADO') return nao('ORIGEM_ATIVA', ONDE.PEDIDO);
  if (cobranca.origem === 'PACOTE' && origem.status !== 'CANCELADO') return nao('ORIGEM_ATIVA', ONDE.PACOTE);
  return { pode: true, modo: 'DIRETO' };
}

const EH_UUID = /^[0-9a-f-]{36}$/i;

/** Carrega o que a decisao precisa (cobranca do negocio, origem, provedor). */
async function contextoDoEstorno({ clienteId, cobrancaId }) {
  const prisma = require('../prisma');
  if (!EH_UUID.test(String(cobrancaId))) return { cobranca: null };
  const cobranca = await prisma.cobranca.findFirst({ where: { id: cobrancaId, clienteId } });
  if (!cobranca) return { cobranca: null };

  let origem = null;
  const ref = cobranca.refId && EH_UUID.test(cobranca.refId) ? cobranca.refId : null;
  if (cobranca.origem === 'AGENDAMENTO') {
    origem = await prisma.agendamento.findFirst({ where: { clienteId, OR: [{ sinalCobrancaId: cobranca.id }, ...(ref ? [{ id: ref }] : [])] } });
  } else if (ref && cobranca.origem === 'VENDA') {
    origem = await prisma.venda.findFirst({ where: { id: ref, clienteId }, select: { id: true, status: true } });
  } else if (ref && cobranca.origem === 'PEDIDO') {
    origem = await prisma.pedido.findFirst({ where: { id: ref, clienteId }, select: { id: true, status: true } });
  } else if (ref && cobranca.origem === 'PACOTE') {
    origem = await prisma.pacoteCliente.findFirst({ where: { id: ref, clienteId }, select: { id: true, status: true } });
  }
  const emDobro = ref && cobranca.origem !== 'AGENDAMENTO' && cobranca.origem !== 'AVULSA'
    ? (await prisma.cobranca.count({ where: { clienteId, origem: cobranca.origem, refId: ref, status: 'PAGO', id: { not: cobranca.id } } })) > 0
    : false;

  let tenant = null;
  try { tenant = await require('./pagamentoService').provedorDoTenant(clienteId); } catch { tenant = null; }
  return { cobranca, origem, emDobro, tenant, provedorAtual: tenant?.config?.provedor || null };
}

/** So a consulta: pode estornar? (a tela mostra o motivo antes de confirmar). */
async function consultarEstorno({ clienteId, cobrancaId }) {
  const ctx = await contextoDoEstorno({ clienteId, cobrancaId });
  const s = situacaoDoEstorno(ctx);
  return { ...s, valor: ctx.cobranca ? Number(ctx.cobranca.valor) : null, metodo: ctx.cobranca?.metodo || null, emDobro: !!ctx.emDobro };
}

/**
 * Devolve o dinheiro da cobranca no provedor e marca ESTORNADO.
 * @returns {Promise<{ok:true, valor:number} | {ok:false, status:number, codigo:string, erro:string}>}
 */
async function estornarCobranca({ clienteId, cobrancaId, usuarioNome = null }) {
  const prisma = require('../prisma');
  const ctx = await contextoDoEstorno({ clienteId, cobrancaId });
  const s = situacaoDoEstorno(ctx);
  if (!s.pode) return { ok: false, status: s.codigo === 'NAO_ENCONTRADA' ? 404 : 409, codigo: s.codigo, erro: s.motivo };
  const { cobranca, tenant } = ctx;
  const recusou = { ok: false, status: 409, codigo: 'SEM_DEVOLUCAO', erro: 'O provedor de pagamento não aceitou a devolução agora. Tente de novo mais tarde ou devolva o valor pelo seu banco.' };

  if (s.modo === 'SINAL') {
    const r = await require('../agenda/sinal').devolverSinalPago(ctx.origem, { pedidoDoDono: true, motivo: 'Devolvido pelo estabelecimento' });
    return r.devolvido ? { ok: true, valor: Number(r.valor) } : recusou;
  }

  // Trava: so um pedido de estorno passa (clique duplo, duas abas).
  const travou = await prisma.cobranca.updateMany({ where: { id: cobranca.id, clienteId, status: 'PAGO' }, data: { status: 'ESTORNADO' } });
  if (travou.count === 0) return { ok: false, status: 409, codigo: 'JA_ESTORNADA', erro: 'Essa cobrança já foi estornada.' };
  try {
    await tenant.psp.estornar(cobranca.provedorCobrancaId);
  } catch (e) {
    console.error('[pagamentos/estornar]', cobranca.id, e?.message);
    await prisma.cobranca.updateMany({ where: { id: cobranca.id, status: 'ESTORNADO' }, data: { status: 'PAGO' } });
    return recusou;
  }
  // Receita lancada direto pela cobranca (pacote pago por Pix): sai do financeiro.
  // Venda e pedido ja tiraram a deles no proprio cancelamento.
  await prisma.lancamentoFinanceiro.updateMany({
    where: { clienteId, tipo: 'RECEITA', status: 'PAGO', descricao: { endsWith: `Pix ${cobranca.id.slice(0, 8)}` } },
    data: { status: 'CANCELADO' },
  }).catch((e) => console.error('[pagamentos/estornar] lancamento', e?.message));
  const valor = Number(cobranca.valor);
  await require('../utils/notificacoes').criarNotificacaoTenant(prisma, {
    clienteId, tipo: 'GENERICA', titulo: 'Pagamento estornado',
    mensagem: `${usuarioNome || 'O estabelecimento'} devolveu R$ ${valor.toFixed(2).replace('.', ',')} da cobrança ${cobranca.id.slice(0, 8)}.`,
    link: '/app/pagamentos',
  }).catch(() => {});
  return { ok: true, valor };
}

module.exports = { situacaoDoEstorno, consultarEstorno, estornarCobranca };
