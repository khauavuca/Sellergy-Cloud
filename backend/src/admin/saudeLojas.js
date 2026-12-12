// =====================================================================
// SAUDE DAS LOJAS (CRM) — como cada cliente esta usando o sistema
// =====================================================================
// Le a tabela uso_diario (telemetria/uso.js) e responde:
//   - lista: uma linha por loja, com a nota de saude e os numeros do periodo;
//   - detalhe: telas mais usadas, botoes mais clicados, caminho entre telas
//     (o fluxo), onde da erro e a evolucao dia a dia.
// "Dificuldade" de uma tela = erros de tela + erros de API que aconteceram
// nela, comparados com quantas vezes ela foi aberta.
// =====================================================================

const prisma = require('../prisma');

const DIA_MS = 24 * 60 * 60 * 1000;
const PERIODOS = [7, 30, 90];

/**
 * Nota de saude de uma loja no periodo. PURA.
 * @param {{ visitas:number, errosTela:number, errosApi:number, diasSemUso:number|null, diasAtivos:number }} n
 * @returns {{ nivel:'boa'|'atencao'|'critica'|'sem-dados', motivo:string, taxaErro:number }}
 */
function notaDeSaude({ visitas = 0, errosTela = 0, errosApi = 0, diasSemUso = null, diasAtivos = 0 }) {
  if (!visitas) return { nivel: 'sem-dados', motivo: 'Ainda não usou o sistema neste período.', taxaErro: 0 };
  const taxaErro = Math.round(((errosTela + errosApi) / visitas) * 1000) / 10;
  if (errosTela >= 10 || taxaErro >= 25) return { nivel: 'critica', motivo: `Muitos erros: ${taxaErro}% das telas abertas tiveram algum problema.`, taxaErro };
  if (diasSemUso !== null && diasSemUso >= 14) return { nivel: 'critica', motivo: `Sem uso há ${diasSemUso} dias.`, taxaErro };
  if (errosTela >= 3 || taxaErro >= 10) return { nivel: 'atencao', motivo: `Erros acima do normal: ${taxaErro}% das telas abertas.`, taxaErro };
  if (diasSemUso !== null && diasSemUso >= 5) return { nivel: 'atencao', motivo: `Sem uso há ${diasSemUso} dias.`, taxaErro };
  if (diasAtivos <= 1) return { nivel: 'atencao', motivo: 'Usou em só um dia no período.', taxaErro };
  return { nivel: 'boa', motivo: 'Uso frequente e poucos erros.', taxaErro };
}

const ORDEM = { critica: 0, atencao: 1, boa: 2, 'sem-dados': 3 };

function inicioDoPeriodo(dias, agora) {
  const d = new Date(agora.getTime() - (dias - 1) * DIA_MS);
  return new Date(`${d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })}T00:00:00.000Z`);
}

function periodoValido(dias) {
  const n = Number(dias);
  return PERIODOS.includes(n) ? n : 30;
}

/** Uma linha por loja (todas, mesmo as sem uso), da pior pra melhor. */
async function listaDeLojas(dias = 30, agora = new Date()) {
  const periodo = periodoValido(dias);
  const desde = inicioDoPeriodo(periodo, agora);
  const [clientes, porTipo, porDia] = await Promise.all([
    prisma.cliente.findMany({ select: { id: true, nome: true, brandNome: true, plano: true, statusAssinatura: true, segmento: true, cortesia: true, criadoEm: true }, orderBy: { nome: 'asc' } }),
    prisma.usoDiario.groupBy({ by: ['clienteId', 'tipo'], where: { dia: { gte: desde } }, _sum: { quantidade: true, segundos: true }, _max: { ultimoEm: true } }),
    prisma.usoDiario.groupBy({ by: ['clienteId', 'dia'], where: { dia: { gte: desde }, tipo: 'TELA' }, _sum: { quantidade: true } }),
  ]);
  const mapa = new Map();
  for (const g of porTipo) {
    const m = mapa.get(g.clienteId) || { TELA: 0, CLIQUE: 0, ERRO_TELA: 0, ERRO_API: 0, segundos: 0, ultimo: null };
    m[g.tipo] = g._sum.quantidade || 0;
    if (g.tipo === 'TELA') m.segundos = g._sum.segundos || 0;
    if (g._max.ultimoEm && (!m.ultimo || g._max.ultimoEm > m.ultimo)) m.ultimo = g._max.ultimoEm;
    mapa.set(g.clienteId, m);
  }
  const diasAtivos = new Map();
  for (const g of porDia) diasAtivos.set(g.clienteId, (diasAtivos.get(g.clienteId) || 0) + 1);

  const lojas = clientes.map((c) => {
    const m = mapa.get(c.id) || { TELA: 0, CLIQUE: 0, ERRO_TELA: 0, ERRO_API: 0, segundos: 0, ultimo: null };
    const diasSemUso = m.ultimo ? Math.floor((agora.getTime() - new Date(m.ultimo).getTime()) / DIA_MS) : null;
    const nota = notaDeSaude({ visitas: m.TELA, errosTela: m.ERRO_TELA, errosApi: m.ERRO_API, diasSemUso, diasAtivos: diasAtivos.get(c.id) || 0 });
    return {
      id: c.id, nome: c.brandNome || c.nome, plano: c.plano, status: c.statusAssinatura, segmento: c.segmento, cortesia: c.cortesia,
      visitas: m.TELA, cliques: m.CLIQUE, errosTela: m.ERRO_TELA, errosApi: m.ERRO_API, minutos: Math.round(m.segundos / 60),
      diasAtivos: diasAtivos.get(c.id) || 0, ultimoUso: m.ultimo, diasSemUso, saude: nota,
    };
  }).sort((a, b) => ORDEM[a.saude.nivel] - ORDEM[b.saude.nivel] || (b.errosTela + b.errosApi) - (a.errosTela + a.errosApi) || b.visitas - a.visitas);

  const conta = (nivel) => lojas.filter((l) => l.saude.nivel === nivel).length;
  return {
    periodo, desde,
    resumo: { lojas: lojas.length, boas: conta('boa'), atencao: conta('atencao'), criticas: conta('critica'), semDados: conta('sem-dados'), erros: lojas.reduce((t, l) => t + l.errosTela + l.errosApi, 0) },
    lojas,
  };
}

/** Junta linhas do mesmo par (chave, chave2) em dias diferentes. PURA. */
function somarPor(linhas, chaveDe) {
  const mapa = new Map();
  for (const l of linhas) {
    const k = chaveDe(l);
    const a = mapa.get(k) || { ...l, quantidade: 0, segundos: 0, ultimoEm: null };
    a.quantidade += l.quantidade;
    a.segundos += l.segundos || 0;
    if (!a.ultimoEm || l.ultimoEm > a.ultimoEm) a.ultimoEm = l.ultimoEm;
    mapa.set(k, a);
  }
  return [...mapa.values()];
}

/**
 * Fluxo entre telas: as passagens mais comuns, agrupadas pela tela de
 * origem. PURA.
 * @param {Array<{chave:string,chave2:string,quantidade:number}>} passagens
 * @returns {Array<{de:string,total:number,para:Array<{tela:string,quantidade:number,pct:number}>}>}
 */
function montarFluxo(passagens, { origens = 6, destinos = 3 } = {}) {
  const porOrigem = new Map();
  for (const p of passagens) {
    const o = porOrigem.get(p.chave) || { de: p.chave, total: 0, para: [] };
    o.total += p.quantidade;
    o.para.push({ tela: p.chave2, quantidade: p.quantidade });
    porOrigem.set(p.chave, o);
  }
  return [...porOrigem.values()]
    .sort((a, b) => b.total - a.total)
    .slice(0, origens)
    .map((o) => ({
      de: o.de, total: o.total,
      para: o.para.sort((a, b) => b.quantidade - a.quantidade).slice(0, destinos).map((d) => ({ ...d, pct: Math.round((d.quantidade / o.total) * 100) })),
    }));
}

/** Tudo de uma loja no periodo. Null = loja nao existe. */
async function detalheDaLoja(clienteId, dias = 30, agora = new Date()) {
  const periodo = periodoValido(dias);
  const desde = inicioDoPeriodo(periodo, agora);
  const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true, nome: true, brandNome: true, plano: true, statusAssinatura: true, segmento: true, cortesia: true, criadoEm: true } });
  if (!cliente) return null;
  const linhas = await prisma.usoDiario.findMany({ where: { clienteId, dia: { gte: desde } }, select: { dia: true, tipo: true, chave: true, chave2: true, quantidade: true, segundos: true, ultimoEm: true } });
  const do_ = (tipo) => linhas.filter((l) => l.tipo === tipo);

  const telas = somarPor(do_('TELA'), (l) => l.chave);
  const errosTela = somarPor(do_('ERRO_TELA'), (l) => `${l.chave}\u0000${l.chave2}`);
  const errosApi = somarPor(do_('ERRO_API'), (l) => `${l.chave}\u0000${l.chave2}`);
  const errosPorTela = new Map();
  for (const e of [...errosTela, ...errosApi]) errosPorTela.set(e.chave, (errosPorTela.get(e.chave) || 0) + e.quantidade);
  const visitas = telas.reduce((t, l) => t + l.quantidade, 0);

  const telasUsadas = telas
    .map((l) => ({ tela: l.chave, visitas: l.quantidade, minutos: Math.round(l.segundos / 60), erros: errosPorTela.get(l.chave) || 0, pct: visitas ? Math.round((l.quantidade / visitas) * 100) : 0 }))
    .sort((a, b) => b.visitas - a.visitas);
  // Dificuldade: telas com erro, da que mais erra (por abertura) pra que menos erra.
  const dificuldade = telasUsadas
    .filter((t) => t.erros > 0)
    .map((t) => ({ ...t, taxa: Math.round((t.erros / Math.max(1, t.visitas)) * 100) }))
    .sort((a, b) => b.erros - a.erros || b.taxa - a.taxa)
    .slice(0, 8);

  const porDiaMapa = new Map();
  for (const l of linhas) {
    const k = l.dia.toISOString().slice(0, 10);
    const d = porDiaMapa.get(k) || { dia: k, visitas: 0, erros: 0 };
    if (l.tipo === 'TELA') d.visitas += l.quantidade;
    if (l.tipo === 'ERRO_TELA' || l.tipo === 'ERRO_API') d.erros += l.quantidade;
    porDiaMapa.set(k, d);
  }
  const porDia = [];
  for (let i = 0; i < periodo; i += 1) {
    const k = new Date(desde.getTime() + i * DIA_MS).toISOString().slice(0, 10);
    porDia.push(porDiaMapa.get(k) || { dia: k, visitas: 0, erros: 0 });
  }

  const ultimo = linhas.reduce((m, l) => (!m || l.ultimoEm > m ? l.ultimoEm : m), null);
  const totErrosTela = errosTela.reduce((t, l) => t + l.quantidade, 0);
  const totErrosApi = errosApi.reduce((t, l) => t + l.quantidade, 0);
  const diasSemUso = ultimo ? Math.floor((agora.getTime() - new Date(ultimo).getTime()) / DIA_MS) : null;
  const diasAtivos = porDia.filter((d) => d.visitas > 0).length;

  return {
    periodo, desde,
    loja: { id: cliente.id, nome: cliente.brandNome || cliente.nome, plano: cliente.plano, status: cliente.statusAssinatura, segmento: cliente.segmento, cortesia: cliente.cortesia, criadoEm: cliente.criadoEm },
    saude: notaDeSaude({ visitas, errosTela: totErrosTela, errosApi: totErrosApi, diasSemUso, diasAtivos }),
    totais: { visitas, cliques: do_('CLIQUE').reduce((t, l) => t + l.quantidade, 0), errosTela: totErrosTela, errosApi: totErrosApi, minutos: Math.round(telas.reduce((t, l) => t + l.segundos, 0) / 60), diasAtivos, ultimoUso: ultimo, diasSemUso },
    telas: telasUsadas.slice(0, 12),
    cliques: somarPor(do_('CLIQUE'), (l) => `${l.chave}\u0000${l.chave2}`).map((l) => ({ tela: l.chave, botao: l.chave2, quantidade: l.quantidade })).sort((a, b) => b.quantidade - a.quantidade).slice(0, 15),
    dificuldade,
    errosTela: errosTela.map((l) => ({ tela: l.chave, mensagem: l.chave2, quantidade: l.quantidade, ultimoEm: l.ultimoEm })).sort((a, b) => b.quantidade - a.quantidade).slice(0, 12),
    errosApi: errosApi.map((l) => ({ tela: l.chave, chamada: l.chave2, quantidade: l.quantidade, ultimoEm: l.ultimoEm })).sort((a, b) => b.quantidade - a.quantidade).slice(0, 12),
    fluxo: montarFluxo(somarPor(do_('FLUXO'), (l) => `${l.chave}\u0000${l.chave2}`)),
    porDia,
  };
}

module.exports = { listaDeLojas, detalheDaLoja, notaDeSaude, montarFluxo, somarPor, periodoValido, PERIODOS };
