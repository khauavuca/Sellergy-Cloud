// =====================================================================
// COBRANCAS QUE FICARAM ABERTAS
// =====================================================================
// Uma cobranca PENDENTE so deixava de ser "Aguardando" quando era paga. Pedido
// cancelado, Pix vencido e link esquecido continuavam somando em "Aguardando
// pagamento" na tela de Pagamentos, e "Vencidas sem pagar" ficava sempre zero.
//
// Aqui ficam as duas saidas que faltavam:
//   cancelarCobrancasAbertas  quem cancela a origem (pedido) cancela a cobranca
//   vencerCobrancas           rotina: Pix/boleto que passou do vencimento vira
//                             EXPIRADO; cobranca de pedido ja cancelado vira
//                             CANCELADO (conserta o que ficou para tras)
//
// Pagamento atrasado continua valendo: cobrancaPagamento aceita PAGO vindo de
// EXPIRADO/CANCELADO. O sinal do agendamento tem rotina propria (agenda/sinal),
// que tambem libera o horario, entao fica de fora do vencimento daqui.
// =====================================================================

const prisma = require('../prisma');

// Folga depois do vencimento: o provedor pode confirmar com alguns minutos de atraso.
const FOLGA_VENCIMENTO_MS = 30 * 60 * 1000;
const ORIGENS_COM_ROTINA_PROPRIA = ['AGENDAMENTO'];

/** Esta cobranca ja pode ser dada como vencida? PURA. */
function deveVencer(cobranca, agora = new Date()) {
  if (!cobranca || cobranca.status !== 'PENDENTE' || !cobranca.vencimento) return false;
  if (ORIGENS_COM_ROTINA_PROPRIA.includes(cobranca.origem)) return false;
  return new Date(cobranca.vencimento).getTime() + FOLGA_VENCIMENTO_MS < new Date(agora).getTime();
}

/**
 * Cancela as cobrancas ainda abertas de uma origem (ex.: o pedido cancelado).
 * No provedor e melhor esforco (pra nao poderem mais ser pagas); aqui sempre.
 */
async function cancelarCobrancasAbertas({ clienteId, origem, refId }) {
  if (!clienteId || !origem || !refId) return { canceladas: 0, noProvedor: 0 };
  const abertas = await prisma.cobranca.findMany({
    where: { clienteId, origem, refId, status: 'PENDENTE' },
    select: { id: true, provedor: true, provedorCobrancaId: true, metodo: true },
  });
  if (!abertas.length) return { canceladas: 0, noProvedor: 0 };
  let tenant = null;
  try { tenant = await require('./pagamentoService').provedorDoTenant(clienteId); } catch { tenant = null; }
  let canceladas = 0;
  let noProvedor = 0;
  for (const c of abertas) {
    if (tenant && c.provedorCobrancaId && tenant.config.provedor === c.provedor) {
      try {
        const r = await tenant.psp.cancelarCobranca(c.provedorCobrancaId, { metodo: c.metodo });
        if (r?.cancelada) noProvedor += 1;
      } catch (e) {
        console.error('[cobrancas] cancelar no provedor', c.id, e?.message);
      }
    }
    const r = await prisma.cobranca.updateMany({ where: { id: c.id, status: 'PENDENTE' }, data: { status: 'CANCELADO' } });
    canceladas += r.count;
  }
  return { canceladas, noProvedor };
}

/** Rotina do worker. Devolve quantas venceram e quantas foram canceladas. */
async function vencerCobrancas({ agora = new Date(), limite = 300 } = {}) {
  const corte = new Date(new Date(agora).getTime() - FOLGA_VENCIMENTO_MS);
  const vencidas = await prisma.cobranca.updateMany({
    where: { status: 'PENDENTE', vencimento: { lt: corte }, origem: { notIn: ORIGENS_COM_ROTINA_PROPRIA } },
    data: { status: 'EXPIRADO' },
  });

  // Cobranca de pedido que ja foi cancelado (inclui link sem vencimento).
  const dePedido = await prisma.cobranca.findMany({
    where: { status: 'PENDENTE', origem: 'PEDIDO', refId: { not: null } },
    select: { clienteId: true, refId: true },
    take: limite,
  });
  let canceladas = 0;
  if (dePedido.length) {
    const cancelados = await prisma.pedido.findMany({
      where: { id: { in: [...new Set(dePedido.map((c) => c.refId))] }, status: 'CANCELADO' },
      select: { id: true, clienteId: true },
    });
    for (const p of cancelados) {
      try {
        const r = await cancelarCobrancasAbertas({ clienteId: p.clienteId, origem: 'PEDIDO', refId: p.id });
        canceladas += r.canceladas;
      } catch (e) {
        console.error('[cobrancas] pedido cancelado', p.id, e?.message);
      }
    }
  }
  return { vencidas: vencidas.count, canceladas };
}

module.exports = { FOLGA_VENCIMENTO_MS, deveVencer, cancelarCobrancasAbertas, vencerCobrancas };
