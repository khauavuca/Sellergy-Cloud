// =====================================================================
// RELATORIO DE VENDAS (CRM) — como anda a venda dos planos do Sellergy
// =====================================================================
// Receita recorrente (MRR/ARR), quem entrou, quem saiu, quanto foi recebido
// mes a mes, divisao por plano, ciclo e segmento, o funil do teste e a
// carteira cliente a cliente. Contas de cortesia (loja de testes e lojas de
// apresentacao) ficam de fora: nao sao venda.
//
// `resumirVendas` e PURA (recebe os dados ja lidos) pra ser testada sem banco.
// =====================================================================

const NOME_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const PAGANTE = new Set(['ATIVA', 'ATRASADA']);
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const chaveMes = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/**
 * @param {object} p
 * @param {Array} p.clientes   clientes (sem cortesia) com plano, ciclo, mensalidade, status e datas
 * @param {Array} p.faturas    faturas desses clientes (clienteId, valor, status, pagaEm, vencimento, formaPagamento)
 * @param {(plano:string, ciclo:string, mensalidade:number)=>number} p.valorDoCiclo
 * @param {(plano:string)=>string} p.nomeDoPlano
 * @param {Date} [p.agora]
 * @param {number} [p.meses]   quantos meses na serie (padrao 12)
 */
function resumirVendas({ clientes, faturas, valorDoCiclo, nomeDoPlano, agora = new Date(), meses = 12 }) {
  const inicioMes = new Date(agora.getFullYear(), agora.getMonth(), 1);
  const inicioMesAnterior = new Date(agora.getFullYear(), agora.getMonth() - 1, 1);
  const mrrDe = (c) => (PAGANTE.has(c.statusAssinatura)
    ? valorDoCiclo(c.plano, c.cicloAssinatura, c.mensalidade) / (c.cicloAssinatura === 'ANUAL' ? 12 : 1)
    : 0);

  // Pagamentos por cliente.
  const porCliente = new Map();
  for (const f of faturas) {
    const p = porCliente.get(f.clienteId) || { pagas: 0, totalPago: 0, primeiro: null, ultimo: null, vencido: 0, aberto: 0 };
    if (f.status === 'PAGA' && f.pagaEm) {
      const quando = new Date(f.pagaEm);
      p.pagas += 1; p.totalPago += Number(f.valor || 0);
      if (!p.primeiro || quando < p.primeiro) p.primeiro = quando;
      if (!p.ultimo || quando > p.ultimo) p.ultimo = quando;
    } else if (f.status === 'VENCIDA') p.vencido += Number(f.valor || 0);
    else if (f.status === 'ABERTA') p.aberto += Number(f.valor || 0);
    porCliente.set(f.clienteId, p);
  }

  // Serie mes a mes.
  const serie = [];
  for (let i = meses - 1; i >= 0; i -= 1) {
    const d = new Date(agora.getFullYear(), agora.getMonth() - i, 1);
    serie.push({ mes: chaveMes(d), rotulo: `${NOME_MES[d.getMonth()]}/${String(d.getFullYear()).slice(2)}`, recebido: 0, cadastros: 0, novosPagantes: 0, cancelamentos: 0 });
  }
  const noMes = new Map(serie.map((m) => [m.mes, m]));
  const somar = (data, campo, valor = 1) => { const m = data && noMes.get(chaveMes(new Date(data))); if (m) m[campo] += valor; };
  for (const f of faturas) if (f.status === 'PAGA' && f.pagaEm) somar(f.pagaEm, 'recebido', Number(f.valor || 0));
  for (const c of clientes) {
    somar(c.criadoEm, 'cadastros');
    somar(c.canceladoEm, 'cancelamentos');
    somar(porCliente.get(c.id)?.primeiro, 'novosPagantes');
  }
  serie.forEach((m) => { m.recebido = r2(m.recebido); });

  // Carteira.
  const pagantes = clientes.filter((c) => PAGANTE.has(c.statusAssinatura));
  const mrr = pagantes.reduce((t, c) => t + mrrDe(c), 0);
  const canceladosNoMes = clientes.filter((c) => c.canceladoEm && new Date(c.canceladoEm) >= inicioMes).length;
  const baseDoMes = pagantes.length + canceladosNoMes;
  const jaPagaram = [...porCliente.values()].filter((p) => p.pagas > 0);
  const totalPago = jaPagaram.reduce((t, p) => t + p.totalPago, 0);
  const recebidoEntre = (de, ate) => faturas.reduce((t, f) => (f.status === 'PAGA' && f.pagaEm && new Date(f.pagaEm) >= de && new Date(f.pagaEm) < ate ? t + Number(f.valor || 0) : t), 0);
  const vencidas = faturas.filter((f) => f.status === 'VENCIDA');

  const agrupar = (chaveDe, nomeDe) => {
    const g = new Map();
    for (const c of pagantes) {
      const k = chaveDe(c) || 'SEM';
      const a = g.get(k) || { chave: k, nome: nomeDe(k), clientes: 0, mrr: 0 };
      a.clientes += 1; a.mrr += mrrDe(c);
      g.set(k, a);
    }
    return [...g.values()].map((a) => ({ ...a, mrr: r2(a.mrr), pct: mrr ? Math.round((a.mrr / mrr) * 100) : 0 })).sort((a, b) => b.mrr - a.mrr);
  };

  // Funil do teste: quem se cadastrou nos ultimos 90 dias.
  const ha90 = new Date(agora.getTime() - 90 * 24 * 60 * 60 * 1000);
  const recentes = clientes.filter((c) => new Date(c.criadoEm) >= ha90);
  const pagaramRecentes = recentes.filter((c) => (porCliente.get(c.id)?.pagas || 0) > 0).length;

  return {
    geradoEm: agora,
    kpis: {
      mrr: r2(mrr), arr: r2(mrr * 12), pagantes: pagantes.length,
      ticketMedio: pagantes.length ? r2(mrr / pagantes.length) : 0,
      emTeste: clientes.filter((c) => c.statusAssinatura === 'TRIAL').length,
      aguardandoPagamento: clientes.filter((c) => c.statusAssinatura === 'AGUARDANDO_PAGAMENTO').length,
      novosPagantesNoMes: serie[serie.length - 1]?.novosPagantes || 0,
      canceladosNoMes,
      churnPct: baseDoMes ? Math.round((canceladosNoMes / baseDoMes) * 1000) / 10 : 0,
      recebidoNoMes: r2(recebidoEntre(inicioMes, new Date(8.64e15))),
      recebidoMesAnterior: r2(recebidoEntre(inicioMesAnterior, inicioMes)),
      emAberto: r2(faturas.reduce((t, f) => (f.status === 'ABERTA' ? t + Number(f.valor || 0) : t), 0)),
      vencido: r2(vencidas.reduce((t, f) => t + Number(f.valor || 0), 0)),
      faturasVencidas: vencidas.length,
      recebidoTotal: r2(totalPago),
      ltvMedio: jaPagaram.length ? r2(totalPago / jaPagaram.length) : 0,
    },
    porMes: serie,
    porPlano: agrupar((c) => c.plano, (k) => nomeDoPlano(k)),
    porCiclo: agrupar((c) => c.cicloAssinatura, (k) => (k === 'ANUAL' ? 'Anual' : 'Mensal')),
    porSegmento: agrupar((c) => c.segmento, (k) => (k === 'SEM' ? 'Sem segmento' : k)),
    funil: {
      cadastros: recentes.length,
      emTeste: recentes.filter((c) => c.statusAssinatura === 'TRIAL').length,
      pagaram: pagaramRecentes,
      desistiram: recentes.filter((c) => c.statusAssinatura === 'CANCELADA' || (c.statusAssinatura === 'SUSPENSA' && !(porCliente.get(c.id)?.pagas))).length,
      conversaoPct: recentes.length ? Math.round((pagaramRecentes / recentes.length) * 100) : 0,
    },
    cancelamentos: clientes
      .filter((c) => c.canceladoEm)
      .sort((a, b) => new Date(b.canceladoEm) - new Date(a.canceladoEm))
      .slice(0, 10)
      .map((c) => ({ id: c.id, nome: c.brandNome || c.nome, plano: nomeDoPlano(c.plano), quando: c.canceladoEm, motivo: c.motivoCancelamento || null, totalPago: r2(porCliente.get(c.id)?.totalPago) })),
    clientes: clientes.map((c) => {
      const p = porCliente.get(c.id) || {};
      return {
        id: c.id, nome: c.brandNome || c.nome, plano: nomeDoPlano(c.plano), ciclo: c.cicloAssinatura, status: c.statusAssinatura, segmento: c.segmento || null,
        mrr: r2(mrrDe(c)), desde: c.criadoEm, primeiroPagamento: p.primeiro || null, ultimoPagamento: p.ultimo || null,
        faturasPagas: p.pagas || 0, totalPago: r2(p.totalPago), vencido: r2(p.vencido), proximaCobranca: c.proximaCobrancaEm || null,
        trialAte: c.trialAte || null, cancelamentoAgendadoPara: c.cancelamentoAgendadoPara || null,
      };
    }).sort((a, b) => b.mrr - a.mrr || b.totalPago - a.totalPago || a.nome.localeCompare(b.nome)),
  };
}

async function relatorioDeVendas(agora = new Date()) {
  const prisma = require('../prisma');
  const { valorDoCiclo } = require('../assinatura/cobranca');
  const { obterPlano } = require('../planos/catalogo');
  const clientes = await prisma.cliente.findMany({
    where: { cortesia: false },
    select: { id: true, nome: true, brandNome: true, plano: true, statusAssinatura: true, cicloAssinatura: true, mensalidade: true, segmento: true, criadoEm: true, canceladoEm: true, motivoCancelamento: true, trialAte: true, proximaCobrancaEm: true, cancelamentoAgendadoPara: true },
  });
  const faturas = await prisma.faturaAssinatura.findMany({
    where: { cliente: { cortesia: false } },
    select: { clienteId: true, valor: true, status: true, pagaEm: true, vencimento: true, formaPagamento: true },
  });
  const cortesias = await prisma.cliente.count({ where: { cortesia: true } });
  return { ...resumirVendas({ clientes, faturas, valorDoCiclo, nomeDoPlano: (p) => obterPlano(p).nome, agora }), cortesias };
}

module.exports = { relatorioDeVendas, resumirVendas };
