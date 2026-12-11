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
//
// Reforma tributaria (dez/2026): MEI e Simples emitem pelo Emissor Nacional
// (o Asaas usa o "codigo do servico" como codigo de tributacao nacional, 6
// digitos, ex.: 010501). O grupo IBS/CBS (CST, classificacao tributaria e
// indicador de operacao) vai junto ou nao vai: grupo pela metade a Receita
// recusa. MEI nao destaca imposto federal nem ISS na nota. Estorno cancela a
// nota (cancelarNotaDaFatura).
// =====================================================================

const prisma = require('../prisma');
const asaas = require('./asaasPlataforma');

const CHAVE = 'notaFiscalAssinatura';
const IMPOSTOS = ['iss', 'pis', 'cofins', 'csll', 'inss', 'ir'];
const REGIMES = ['MEI', 'SIMPLES', 'NORMAL'];
const PADRAO = {
  ativo: false, ativadoEm: null,
  regime: 'MEI',
  servicoCodigo: '', servicoNome: '',
  nbs: '',
  cst: '', classificacaoTributaria: '', indicadorOperacao: '',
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
  const regime = REGIMES.includes(corpo?.regime) ? corpo.regime : 'MEI';
  // Emissor Nacional: codigo de tributacao nacional tem 6 digitos (010501).
  if (servicoCodigo && regime !== 'NORMAL' && !/^\d{6}$/.test(servicoCodigo.replace(/\D/g, ''))) campos.push('servicoCodigo');
  const impostos = {};
  for (const k of IMPOSTOS) {
    const n = corpo?.[k] === undefined || corpo?.[k] === '' || corpo?.[k] === null ? 0 : Number(String(corpo[k]).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 30) campos.push(k);
    // MEI paga tudo no DAS: a nota sai sem imposto destacado (a Receita recusa).
    else if (regime === 'MEI' && n > 0) campos.push(k);
    // Simples: o Asaas nao aceita PIS, COFINS e CSLL na nota.
    else if (regime === 'SIMPLES' && n > 0 && ['pis', 'cofins', 'csll'].includes(k)) campos.push(k);
    else impostos[k] = Math.round(n * 100) / 100;
  }
  const retemIss = regime !== 'MEI' && corpo?.retemIss === true;
  // NBS: 9 digitos, guardado no formato do Asaas (1.1103.22.00).
  const nbsDig = texto(corpo?.nbs, 20).replace(/\D/g, '');
  let nbs = '';
  if (nbsDig && nbsDig.length !== 9) campos.push('nbs');
  else if (nbsDig) nbs = `${nbsDig[0]}.${nbsDig.slice(1, 5)}.${nbsDig.slice(5, 7)}.${nbsDig.slice(7, 9)}`;
  // Grupo IBS/CBS: os tres juntos ou nenhum.
  const cst = texto(corpo?.cst, 10).replace(/\D/g, '');
  const classificacaoTributaria = texto(corpo?.classificacaoTributaria, 10).replace(/\D/g, '');
  const indicadorOperacao = texto(corpo?.indicadorOperacao, 10).replace(/\D/g, '');
  const grupo = [cst, classificacaoTributaria, indicadorOperacao];
  if (grupo.some(Boolean)) {
    if (!/^\d{3}$/.test(cst)) campos.push('cst');
    if (!/^\d{6}$/.test(classificacaoTributaria) || (cst && !classificacaoTributaria.startsWith(cst))) campos.push('classificacaoTributaria');
    if (!/^\d{6}$/.test(indicadorOperacao)) campos.push('indicadorOperacao');
  }
  if (campos.length) return { erro: 'Confira os campos da nota fiscal.', campos };
  return {
    config: {
      ativo,
      // Data de quando ligou: so faturas pagas depois disso ganham nota.
      ativadoEm: ativo ? (anterior?.ativo && anterior.ativadoEm ? anterior.ativadoEm : agora.toISOString()) : null,
      regime,
      servicoCodigo: regime === 'NORMAL' ? servicoCodigo : servicoCodigo.replace(/\D/g, ''),
      servicoNome, descricao, observacoes,
      nbs, cst, classificacaoTributaria, indicadorOperacao,
      retemIss,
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
  const mei = (config.regime || 'MEI') === 'MEI';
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
      retainIss: mei ? false : Boolean(config.retemIss),
      ...Object.fromEntries(IMPOSTOS.map((k) => [k, mei ? 0 : (config[k] || 0)])),
      ...(config.nbs ? { nbsCode: config.nbs } : {}),
      // Grupo IBS/CBS so vai inteiro (validarConfig garante).
      ...(config.cst && config.classificacaoTributaria && config.indicadorOperacao ? {
        taxSituationCode: config.cst,
        taxClassificationCode: config.classificacaoTributaria,
        operationIndicatorCode: config.indicadorOperacao,
      } : {}),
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
    const depois = await prisma.faturaAssinatura.update({ where: { id: f.id }, data: { notaFiscalId: nota?.id || null, notaFiscalStatus: nota?.status || 'SCHEDULED', notaFiscalErro: null } });
    // Estornou enquanto a nota era agendada: ja cancela.
    if (depois?.status && depois.status !== 'PAGA') await cancelarNotaDaFatura(f.id);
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
 * Cancela a nota de uma fatura estornada. Falha (prazo vencido, prefeitura
 * recusou) fica anotada na fatura pro suporte cancelar a mao.
 * @returns {Promise<boolean>} se pediu o cancelamento
 */
async function cancelarNotaDaFatura(faturaId) {
  const f = await prisma.faturaAssinatura.findUnique({ where: { id: faturaId }, select: { id: true, notaFiscalId: true, notaFiscalStatus: true } });
  if (!f?.notaFiscalId || ['CANCELED', 'PROCESSING_CANCELLATION', 'ERROR'].includes(f.notaFiscalStatus)) return false;
  try {
    const nota = await asaas.cancelarNotaFiscal(f.notaFiscalId);
    await prisma.faturaAssinatura.update({ where: { id: f.id }, data: { notaFiscalStatus: nota?.status || 'PROCESSING_CANCELLATION', notaFiscalErro: null } });
    return true;
  } catch (e) {
    await prisma.faturaAssinatura.update({
      where: { id: f.id },
      data: { notaFiscalErro: `Estornada, mas a nota não foi cancelada: ${String(e?.message || 'erro no Asaas').slice(0, 250)}` },
    });
    console.error('[assinatura/nota] cancelar', f.id, e?.status, e?.message);
    return false;
  }
}

const NOTA_EM_ANDAMENTO = ['SCHEDULED', 'SYNCHRONIZED', 'PROCESSING_CANCELLATION'];

/**
 * Rotina: confere no Asaas as notas que ainda nao tem resposta final. Nota
 * recusada (ERROR) ou cancelamento negado fica anotado na fatura pro suporte.
 * @returns {Promise<number>} quantas mudaram de situacao
 */
async function atualizarNotasEmAndamento() {
  if (!asaas.ativo()) return 0;
  const abertas = await prisma.faturaAssinatura.findMany({
    where: { notaFiscalId: { not: null }, notaFiscalStatus: { in: NOTA_EM_ANDAMENTO } },
    select: { id: true, notaFiscalId: true, notaFiscalStatus: true }, take: 50,
  });
  let n = 0;
  for (const f of abertas) {
    try {
      const nota = await asaas.consultarNotaFiscal(f.notaFiscalId);
      if (!nota?.status || nota.status === f.notaFiscalStatus) continue;
      const problema = nota.status === 'ERROR' ? 'Nota recusada'
        : nota.status === 'CANCELLATION_DENIED' ? 'Cancelamento da nota negado' : null;
      await prisma.faturaAssinatura.update({
        where: { id: f.id },
        data: {
          notaFiscalStatus: nota.status,
          ...(problema ? { notaFiscalErro: `${problema}: ${String(nota.statusDescription || 'sem detalhe do Asaas').slice(0, 250)}` } : {}),
        },
      });
      n += 1;
    } catch (e) {
      console.error('[assinatura/nota] conferir', f.id, e?.status, e?.message);
    }
  }
  return n;
}

/**
 * Confere no Asaas se os codigos existem (e se a classificacao e do CST).
 * So acusa o que o Asaas respondeu que nao existe; Asaas fora nao bloqueia.
 * @returns {Promise<string[]>} campos com codigo desconhecido
 */
async function conferirCodigos(config) {
  if (!asaas.ativo()) return [];
  const ruins = [];
  const confere = async (campo, tipo, codigo, extra) => {
    if (!codigo) return;
    const achou = await asaas.buscarCodigosFiscais(tipo, codigo).catch(() => null);
    if (!achou) return;
    const item = achou.find((x) => x.codigo === codigo);
    if (!item || (extra && !extra(item))) ruins.push(campo);
  };
  await Promise.all([
    config.regime !== 'NORMAL' ? confere('servicoCodigo', 'servico', config.servicoCodigo) : null,
    confere('nbs', 'nbs', config.nbs),
    confere('cst', 'cst', config.cst),
    confere('classificacaoTributaria', 'classificacao', config.classificacaoTributaria, (x) => !x.cst || x.cst === config.cst),
    confere('indicadorOperacao', 'indicador', config.indicadorOperacao),
  ]);
  return ruins;
}

/** Situacao da conta do Asaas pra tela do CRM (tipo de empresa e cadastro fiscal). */
async function situacaoConta() {
  if (!asaas.ativo()) return null;
  const [conta, fiscal] = await Promise.all([
    asaas.informacoesComerciais().catch(() => null),
    asaas.informacoesFiscais().catch((e) => (Number(e?.status) === 404 ? null : undefined)),
  ]);
  return {
    tipoEmpresa: conta?.companyType || null,
    cidade: conta?.city?.name || null,
    // undefined = nao deu pra consultar; null = nao fez o cadastro fiscal.
    cadastroFiscal: fiscal === undefined ? null : Boolean(fiscal),
    regimeNoAsaas: fiscal?.simpleNationalType || null,
  };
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
  CHAVE, PADRAO, IMPOSTOS, REGIMES,
  validarConfig, corpoDaNota,
  lerConfig, salvarConfig, emitirNotaDaFatura, emitirNotasPendentes, notaDaFatura,
  cancelarNotaDaFatura, situacaoConta, atualizarNotasEmAndamento, conferirCodigos,
};
