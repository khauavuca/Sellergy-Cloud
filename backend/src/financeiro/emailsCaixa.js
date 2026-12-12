// E-mails do caixa pro dono do negocio:
//   - resumo do dia (sai na virada, junto do fechamento automatico da 00:01);
//   - fechamento do mes (quando o relatorio mensal e gerado, dia 7).
// As funcoes "montar*" sao PURAS (testaveis); as "enviar*" buscam e mandam.

const prisma = require('../prisma');
const { brl } = require('../pedidos/regras');
const { baseUrlApp } = require('../utils/emailModelo');
const { enviarAoDono } = require('../utils/emailDono');

const NOME_METODO = {
  PIX: 'Pix', DINHEIRO: 'Dinheiro', CREDITO: 'Cartão de crédito', DEBITO: 'Cartão de débito',
  CARTAO_CREDITO: 'Cartão de crédito', CARTAO_DEBITO: 'Cartão de débito', BOLETO: 'Boleto', LINK: 'Link de pagamento',
};
const NOMES_MES = ['', 'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const dataCurta = (d) => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' });
const pct = (v) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/** O dia teve movimento que valha um e-mail? PURA. */
function diaTeveMovimento(r) {
  return r.vendas.qtd > 0 || r.despesas.qtd > 0 || r.caixa.sangrias > 0 || r.caixa.suprimentos > 0;
}

/** Conteudo do e-mail do resumo do dia. PURA. */
function montarResumoDiario({ nomeNegocio, dia, resumo: r }) {
  const saldo = r.vendas.total - r.despesas.total;
  const blocos = [
    {
      titulo: 'Vendas do dia',
      linhas: [
        ['Vendas concluídas', String(r.vendas.qtd)],
        ['Ticket médio', brl(r.vendas.qtd > 0 ? r.vendas.total / r.vendas.qtd : 0)],
        ...(r.vendas.canceladas > 0 ? [['Vendas canceladas', String(r.vendas.canceladas)]] : []),
      ],
    },
    { titulo: 'Como recebeu', linhas: r.vendas.porMetodo.map((m) => [NOME_METODO[m.metodo] || m.metodo || 'Não informado', brl(m.total)]) },
    {
      titulo: 'Caixa',
      linhas: [
        ['Despesas pagas', brl(r.despesas.total)],
        ['Saldo do dia (vendas menos despesas)', brl(saldo)],
        ...(r.caixa.sangrias > 0 ? [['Sangrias', brl(r.caixa.sangrias)]] : []),
        ...(r.caixa.suprimentos > 0 ? [['Suprimentos', brl(r.caixa.suprimentos)]] : []),
        ...(r.caixa.sessoesFechadas > 0 ? [['Caixas fechados', String(r.caixa.sessoesFechadas)]] : []),
        ...(r.caixa.conferidos > 0 ? [['Diferença na conferência', brl(r.caixa.diferenca)]] : []),
      ],
    },
  ];
  return {
    assunto: `Resumo do dia ${dataCurta(dia)}: ${brl(r.vendas.total)} em vendas`,
    marca: nomeNegocio || 'Sellergy Cloud',
    selo: 'Fechamento do dia',
    titulo: `Resumo de ${dataCurta(dia)}`,
    destaque: brl(r.vendas.total),
    paragrafos: [r.vendas.qtd > 0
      ? `Foram ${r.vendas.qtd} ${r.vendas.qtd === 1 ? 'venda' : 'vendas'} no dia.`
      : 'O dia não teve vendas, mas teve movimento no caixa.'],
    blocos,
    botao: { texto: 'Abrir o caixa', link: `${baseUrlApp()}/app/caixa` },
    rodape: 'Você recebe este resumo todo dia em que o negócio teve movimento.',
  };
}

/** Conteudo do e-mail do fechamento do mes, a partir do snapshot do relatorio mensal. PURA. */
function montarFechamentoMensal({ nomeNegocio, ano, mes, dados }) {
  const f = dados?.financeiro || {};
  const v = dados?.vendas || {};
  const c = dados?.caixa || {};
  const top = Array.isArray(v.topProdutos) ? v.topProdutos.slice(0, 5) : [];
  return {
    assunto: `Fechamento de ${NOMES_MES[mes]} de ${ano}: lucro de ${brl(f.lucroLiquido)}`,
    marca: nomeNegocio || 'Sellergy Cloud',
    selo: 'Fechamento do mês',
    titulo: `Como foi ${NOMES_MES[mes]} de ${ano}`,
    destaque: brl(f.receitaBruta),
    paragrafos: [`Receita do mês. O resultado, depois das despesas, foi de ${brl(f.lucroLiquido)} (margem de ${pct(f.margemLiquida)}).`],
    blocos: [
      {
        titulo: 'Resultado',
        linhas: [
          ['Receita', brl(f.receitaBruta)],
          ['Despesas variáveis', brl(f.despesasVariaveis)],
          ['Despesas fixas', brl(f.despesasFixas)],
          ['Resultado do mês', brl(f.lucroLiquido)],
        ],
      },
      { titulo: 'Vendas', linhas: [['Vendas concluídas', String(v.total || 0)], ['Ticket médio', brl(v.ticketMedio)]] },
      {
        titulo: 'Caixa',
        linhas: [
          ['Caixas fechados', String(c.sessoesFechadas || 0)],
          ['Sangrias', brl(c.totalSangrias)],
          ['Suprimentos', brl(c.totalSuprimentos)],
          ['Diferença acumulada na conferência', brl(c.diferencaAcumulada)],
        ],
      },
      { titulo: 'Mais vendidos', linhas: top.map((p) => [`${p.nome}${p.quantidade ? ` (${p.quantidade})` : ''}`, brl(p.receita)]) },
    ],
    botao: { texto: 'Ver o relatório completo', link: `${baseUrlApp()}/app/relatorios/mensais/${ano}-${String(mes).padStart(2, '0')}` },
    rodape: 'Você recebe este fechamento uma vez por mês, quando o relatório do mês anterior é gerado.',
  };
}

/** Numeros do dia [inicio, fim] de um negocio. */
async function resumoDoDia(clienteId, inicio, fim) {
  const noDia = { gte: inicio, lte: fim };
  const [vendas, canceladas, despesas, movs, sessoes] = await Promise.all([
    prisma.venda.groupBy({ by: ['metodoPagamento'], where: { clienteId, status: 'COMPLETED', data: noDia }, _count: true, _sum: { valor: true } }),
    prisma.venda.count({ where: { clienteId, status: 'CANCELLED', dataCancelamento: noDia } }),
    prisma.lancamentoFinanceiro.aggregate({ where: { clienteId, tipo: 'DESPESA', status: 'PAGO', dataPagamento: noDia }, _count: true, _sum: { valor: true } }),
    prisma.saldoHistorico.findMany({ where: { clienteId, tipo: { in: ['SANGRIA', 'SUPRIMENTO'] }, data: noDia }, select: { tipo: true, valor: true } }),
    // Fechadas no dia, mais as que a rotina da 00:01 fechou logo depois da virada.
    prisma.sessaoCaixa.findMany({
      where: { clienteId, status: 'FECHADA', abertaEm: { lte: fim }, fechadaEm: { gte: inicio, lte: new Date(fim.getTime() + 2 * 3600 * 1000) } },
      select: { saldoFinalReal: true, diferenca: true, origem: true },
    }),
  ]);
  const porMetodo = vendas
    .map((g) => ({ metodo: g.metodoPagamento, qtd: g._count, total: Number(g._sum.valor || 0) }))
    .sort((a, b) => b.total - a.total);
  const conferidas = sessoes.filter((s) => s.origem === 'MANUAL' && s.saldoFinalReal !== null && s.saldoFinalReal !== undefined);
  return {
    vendas: {
      qtd: porMetodo.reduce((a, m) => a + m.qtd, 0),
      total: porMetodo.reduce((a, m) => a + m.total, 0),
      canceladas,
      porMetodo,
    },
    despesas: { qtd: despesas._count || 0, total: Number(despesas._sum.valor || 0) },
    caixa: {
      sangrias: movs.filter((m) => m.tipo === 'SANGRIA').reduce((a, m) => a + Number(m.valor || 0), 0),
      suprimentos: movs.filter((m) => m.tipo === 'SUPRIMENTO').reduce((a, m) => a + Number(m.valor || 0), 0),
      sessoesFechadas: sessoes.length,
      conferidos: conferidas.length,
      diferenca: conferidas.reduce((a, s) => a + Number(s.diferenca || 0), 0),
    },
  };
}

/** Ontem, no fuso do servidor (America/Sao_Paulo). */
function intervaloDeOntem(agora = new Date()) {
  const inicio = new Date(agora);
  inicio.setDate(inicio.getDate() - 1);
  inicio.setHours(0, 0, 0, 0);
  const fim = new Date(inicio);
  fim.setHours(23, 59, 59, 999);
  return { inicio, fim };
}

/** Manda o resumo de ontem pra cada negocio ativo que teve movimento. */
async function enviarResumosDiarios({ agora = new Date() } = {}) {
  const { inicio, fim } = intervaloDeOntem(agora);
  const tenants = await prisma.cliente.findMany({ where: { status: 'ACTIVE' }, select: { id: true, nome: true, brandNome: true } });
  let enviados = 0;
  for (const t of tenants) {
    try {
      const resumo = await resumoDoDia(t.id, inicio, fim);
      if (!diaTeveMovimento(resumo)) continue;
      const r = await enviarAoDono(t.id, montarResumoDiario({ nomeNegocio: t.brandNome || t.nome, dia: inicio, resumo }));
      if (r.ok) enviados += 1;
    } catch (e) {
      console.error(`[email/resumo-diario] ${t.id}:`, e?.message);
    }
  }
  return { enviados, negocios: tenants.length };
}

/** Manda o fechamento do mes pra um negocio (relatorio mensal ja gerado). */
async function enviarFechamentoMensal({ clienteId, ano, mes }) {
  const [rel, cliente] = await Promise.all([
    prisma.relatorioMensal.findUnique({ where: { clienteId_ano_mes: { clienteId, ano, mes } }, select: { dados: true } }),
    prisma.cliente.findUnique({ where: { id: clienteId }, select: { nome: true, brandNome: true } }),
  ]);
  if (!rel?.dados) return { ok: false, motivo: 'SEM_RELATORIO' };
  return enviarAoDono(clienteId, montarFechamentoMensal({ nomeNegocio: cliente?.brandNome || cliente?.nome, ano, mes, dados: rel.dados }));
}

module.exports = {
  montarResumoDiario, montarFechamentoMensal, diaTeveMovimento, intervaloDeOntem,
  resumoDoDia, enviarResumosDiarios, enviarFechamentoMensal,
};
