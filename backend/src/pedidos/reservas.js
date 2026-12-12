// =====================================================================
// PEDIDOS — reserva de estoque dos pedidos em aberto.
// =====================================================================
// Pedido que ainda espera pagamento (NOVO ou AGUARDANDO_PAGAMENTO) segura as
// pecas dele: a vitrine, o checkout e o bot contam so o que sobra. Sem isso
// dois clientes compravam a ultima peca e um deles pagava por algo que nao
// existia mais.
//
// A reserva NAO e uma coluna: e a soma dos itens dos pedidos em aberto. Por
// isso ela se desfaz sozinha, sem contador pra dessincronizar:
//   - cancelou ou venceu em 24 h -> o pedido sai da soma, a peca volta;
//   - pagou -> o pedido sai da soma na MESMA transacao em que a venda baixa
//     o estoqueAtual, entao a peca nunca e descontada duas vezes.
//
// Disputa pela ultima unidade: criarPedido le as reservas e grava o pedido
// dentro da transacao que segura a trava do negocio (pedido:<clienteId>),
// entao dois pedidos simultaneos passam um de cada vez e o segundo ja
// enxerga a reserva do primeiro.
// =====================================================================

const STATUS_QUE_RESERVAM = Object.freeze(['NOVO', 'AGUARDANDO_PAGAMENTO']);

/**
 * Soma as quantidades por variacao dos pedidos recebidos. PURA.
 * @param {Array<{itens:any}>} pedidos
 * @returns {Map<string, number>} variacaoId -> quantidade reservada
 */
function somarReservas(pedidos) {
  const mapa = new Map();
  for (const p of pedidos || []) {
    for (const it of Array.isArray(p?.itens) ? p.itens : []) {
      const id = typeof it?.variacaoId === 'string' ? it.variacaoId : '';
      const q = Number(it?.quantidade);
      if (!id || !Number.isFinite(q) || q <= 0) continue;
      mapa.set(id, (mapa.get(id) || 0) + q);
    }
  }
  return mapa;
}

/**
 * Quanto da pra vender agora: saldo menos o que esta reservado. Nunca
 * negativo (venda no balcao pode ter levado uma peca reservada). PURA.
 */
function disponivel(estoqueAtual, reservado) {
  return Math.max(0, (Number(estoqueAtual) || 0) - (Number(reservado) || 0));
}

/**
 * Reservas do negocio, por variacao. Sempre filtra por clienteId.
 * @param {Object} client  prisma ou tx
 * @param {string} clienteId
 * @param {{excetoPedidoId?:string|null}} [opcoes]  pedido que nao conta (ele mesmo)
 * @returns {Promise<Map<string, number>>}
 */
async function reservasDoNegocio(client, clienteId, { excetoPedidoId = null } = {}) {
  const abertos = await client.pedido.findMany({
    where: {
      clienteId,
      status: { in: [...STATUS_QUE_RESERVAM] },
      ...(excetoPedidoId ? { id: { not: excetoPedidoId } } : {}),
    },
    select: { itens: true },
  });
  return somarReservas(abertos);
}

module.exports = { STATUS_QUE_RESERVAM, somarReservas, disponivel, reservasDoNegocio };
