// =====================================================================
// NOTA FISCAL DA MENSALIDADE (NFS-e pelo Asaas)
// =====================================================================
// Ligada no CRM (Integracoes > Cobranca dos planos > Nota fiscal). Exige que
// a conta do Asaas da plataforma ja tenha o cadastro na prefeitura (inscricao
// municipal, certificado e servico). Desligada, nada acontece.
//
// Quando uma fatura do Asaas e paga, agendamos a nota (POST /invoices) e
// guardamos o id. A prefeitura autoriza depois; o cliente baixa o PDF em
// Meu plano (consulta ao vivo). So faturas pagas depois de ligar entram: nada
// retroativo. A rotina diaria tenta de novo as que falharam por rede.
// =====================================================================

const prisma = require('../prisma');
const asaas = require('./asaasPlataforma');

const CHAVE = 'notaFiscalAssinatura';
const IMPOSTOS = ['iss', 'pis', 'cofins', 'csll', 'inss', 'ir'];
const PADRAO = {
  ativo: false, ativadoEm: null,
  servicoCodigo: '', servicoNome: '',
  descricao: 'Assinatura do Sellergy Cloud - {plano} ({ciclo}), competência {competencia}.',
  observacoes: '',
  retemIss: false, iss: 0, pis: 0, cofins: 0, csll: 0, inss: 0, ir: 0,
};

// ---------------------------------------------------------------------
// Puras
// ---------------------------------------------------------------------

/**
 * Valida o que veio do CRM. PURA.
 * @returns {{ erro?: string, campos?: string[], config?: Object }}
 */
function validarConfig(corpo, anterior = PADRAO, agora = new Date()) {
  const campos = [];
  const ativo = corpo?.ativo === true;
  const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const servicoCodigo = texto(corpo?.servicoCodigo, 30);
  const servicoNome = texto(corpo?.servicoNome, 250);
  const descricao = texto(corpo?.descricao, 500) || PADRAO.descricao;
  const observacoes = texto(corpo?.observacoes, 250);
  if (ativo && !servicoCodigo) campos.push('servicoCodigo');
  if (ativo && !servicoNome) campos.push('servicoNome');
  const impostos = {};
  for (const k of IMPOSTOS) {
    const n = corpo?.[k] === undefined || corpo?.[k] === '' || corpo?.[k] === null ? 0 : Number(String(corpo[k]).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 30) campos.push(k);
    else impostos[k] = Math.round(n * 100) / 100;
  }
  if (campos.length) return { erro: 'Confira os campos da nota fiscal.', campos };
  return {
    config: {
      ativo,
      // Data de quando ligou: so faturas pagas depois disso ganham nota.
      ativadoEm: ativo ? (anterior?.ativo && anterior.ativadoEm ? anterior.ativadoEm : agora.toISOString()) : null,
      servicoCodigo, servicoNome, descricao, observacoes,
      retemIss: corpo?.retemIss === true,
      ...impostos,
    },
  };
}

const NOME_PLANO = { BASIC: 'Basic', PRO: 'Pro', PREMIUM: 'Premium' };

/** Corpo do POST /invoices do Asaas. PURA. */
function corpoDaNota(config, fatura, cliente, agora = new Date()) {
  const descricao = String(config.descricao || PADRAO.descricao)
    .replace('{plano}', NOME_PLANO[cliente?.plano] || cliente?.plano || '')
    .replace('{ciclo}', cliente?.cicloAssinatura === 'ANUAL' ? 'anual' : 'mensal')
    .replace('{competencia}', fatura.competencia || '');
  return {
    payment: fatura.cobrancaExternaId,
    serviceDescription: descricao,
    observations: config.observacoes || descricao,
    value: Number(fatura.valor),
    deductions: 0,
    effectiveDate: agora.toISOString().slice(0, 10),
    municipalServiceCode: config.servicoCodigo,
    municipalServiceName: config.servicoNome,
    taxes: {
      retainIss: Boolean(config.retemIss),
      iss: config.iss || 0, pis: config.pis || 0, cofins: config.cofins || 0, csll: config.csll || 0, inss: config.inss || 0, ir: config.ir || 0,
    },
  };
}

// ---------------------------------------------------------------------
// Banco e Asaas
// ---------------------------------------------------------------------

async function lerConfig() {
  const linha = await prisma.configPlataforma.findUnique({ where: { chave: CHAVE } });
  return { ...PADRAO, ...(linha?.valor && typeof linha.valor === 'object' ? linha.valor : {}) };
}

async function salvarConfig(config) {
  await prisma.configPlataforma.upsert({ where: { chave: CHAVE }, create: { chave: CHAVE, valor: config }, update: { valor: config } });
  return config;
}

/** Erros que nao adianta repetir (cadastro, dados): ficam anotados na fatura. */
function erroDefinitivo(e) {
  return Number(e?.status) >= 400 && Number(e?.status) < 500 && Number(e?.status) !== 429;
}

/**
 * Agenda a nota de uma fatura paga. Idempotente: so quem marca a fatura
 * (notaFiscalStatus null -> EMITINDO) chama o Asaas.
 * @returns {Promise<boolean>} se agendou agora
 */
async function emitirNotaDaFatura(faturaId, { agora = new Date(), config } = {}) {
  const cfg = config || await lerConfig();
  if (!cfg.ativo || !asaas.ativo()) return false;
  const f = await prisma.faturaAssinatura.findUnique({
    where: { id: faturaId },
    select: {
      id: true, status: true, valor: true, competencia: true, pagaEm: true, cobrancaExternaId: true, notaFiscalId: true, notaFiscalStatus: true,
      cliente: { select: { plano: true, cicloAssinatura: true } },
    },
  });
  if (!f || f.status !== 'PAGA' || !f.cobrancaExternaId || f.notaFiscalId || f.notaFiscalStatus) return false;
  if (cfg.ativadoEm && f.pagaEm && new Date(f.pagaEm) < new Date(cfg.ativadoEm)) return false;
  const marcou = await prisma.faturaAssinatura.updateMany({ where: { id: f.id, notaFiscalId: null, notaFiscalStatus: null }, data: { notaFiscalStatus: 'EMITINDO' } });
  if (marcou.count !== 1) return false;
  try {
    const nota = await asaas.emitirNotaFiscal(corpoDaNota(cfg, f, f.cliente, agora));
    await prisma.faturaAssinatura.update({ where: { id: f.id }, data: { notaFiscalId: nota?.id || null, notaFiscalStatus: nota?.status || 'SCHEDULED', notaFiscalErro: null } });
    return true;
  } catch (e) {
    const definitivo = erroDefinitivo(e);
    await prisma.faturaAssinatura.update({
      where: { id: f.id },
      // Rede ou Asaas fora: libera pra rotina tentar de novo. Dados: anota.
      data: definitivo ? { notaFiscalStatus: 'ERROR', notaFiscalErro: String(e?.message || 'Erro ao emitir.').slice(0, 300) } : { notaFiscalStatus: null },
    });
    console.error('[assinatura/nota]', f.id, e?.status, e?.message);
    return false;
  }
}

/** Rotina: notas das faturas pagas que ainda nao tem (desde que ligou). */
async function emitirNotasPendentes(agora = new Date()) {
  const cfg = await lerConfig();
  if (!cfg.ativo || !asaas.ativo()) return 0;
  const pendentes = await prisma.faturaAssinatura.findMany({
    where: {
      status: 'PAGA', cobrancaExternaId: { not: null }, notaFiscalId: null, notaFiscalStatus: null,
      ...(cfg.ativadoEm ? { pagaEm: { gte: new Date(cfg.ativadoEm) } } : {}),
    },
    select: { id: true }, take: 30,
  });
  let n = 0;
  for (const p of pendentes) if (await emitirNotaDaFatura(p.id, { agora, config: cfg })) n += 1;
  return n;
}

/**
 * PDF da nota pro cliente (consulta ao vivo e atualiza o status).
 * @returns {Promise<{ url: string|null, status: string, mensagem?: string }>}
 */
async function notaDaFatura(clienteId, faturaId) {
  const f = await prisma.faturaAssinatura.findFirst({ where: { id: faturaId, clienteId }, select: { id: true, notaFiscalId: true, notaFiscalStatus: true } });
  if (!f) throw Object.assign(new Error('Fatura não encontrada.'), { code: 'P2025' });
  if (!f.notaFiscalId) throw Object.assign(new Error('Esta fatura não tem nota fiscal.'), { code: 'NOTA_INDISPONIVEL' });
  const nota = await asaas.consultarNotaFiscal(f.notaFiscalId);
  if (nota?.status && nota.status !== f.notaFiscalStatus) {
    await prisma.faturaAssinatura.update({ where: { id: f.id }, data: { notaFiscalStatus: nota.status } });
  }
  if (nota?.status === 'AUTHORIZED' && nota.pdfUrl) return { url: nota.pdfUrl, status: nota.status };
  const mensagem = ['CANCELED', 'PROCESSING_CANCELLATION'].includes(nota?.status) ? 'A nota fiscal desta fatura foi cancelada.'
    : nota?.status === 'ERROR' ? 'A prefeitura recusou a nota. Nossa equipe vai corrigir e emitir de novo.'
      : 'A nota fiscal ainda está sendo emitida pela prefeitura. Tente de novo mais tarde.';
  return { url: null, status: nota?.status || 'SCHEDULED', mensagem };
}

module.exports = {
  CHAVE, PADRAO, IMPOSTOS,
  validarConfig, corpoDaNota,
  lerConfig, salvarConfig, emitirNotaDaFatura, emitirNotasPendentes, notaDaFatura,
};
