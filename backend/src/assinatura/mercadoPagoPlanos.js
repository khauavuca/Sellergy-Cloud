// =====================================================================
// PLANOS DO SELLERGY POR PIX DO MERCADO PAGO
// =====================================================================
// Segundo caminho pra receber a mensalidade (o primeiro e o Asaas, que
// continua no lugar). O admin cola no CRM a chave da conta Mercado Pago da
// Sellergy e liga "cobrar os planos por aqui". Enquanto estiver ligado:
//   - quem assina cai no modo de fatura local (cobranca.js, "modo manual");
//   - a fatura ganha um Pix gerado aqui (QR Code e copia e cola);
//   - o pagamento e conferido NA API do Mercado Pago (tela, aviso do MP e
//     rotina diaria) e a baixa e a mesma do admin (marcarFaturaPaga).
// Pix: todo mes sai um Pix novo. Cartao de credito todo mes, sem o cliente
// fazer nada: ver mercadoPagoCartao.js. Sem boleto. Faturas que ja nasceram
// no Asaas seguem no Asaas.
//
// SEGURANCA: o aviso do Mercado Pago nao e lido como verdade. Ele so diz
// "confira a fatura X"; a situacao vem da consulta com a NOSSA chave, e o
// pagamento so vale com a referencia da fatura, aprovado e no valor cheio.
// A chave fica cifrada no cofre e nunca volta pela API.
// =====================================================================

const prisma = require('../prisma');
const { fetchComRetentativa } = require('../utils/httpSeguro');

const TIPO = 'MERCADO_PAGO_KEY';
const NOME = 'Mercado Pago (planos do Sellergy)';
const BASE = 'https://api.mercadopago.com';
const PREFIXO = 'mp:';
const INTERVALO_MS = 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let estado = { token: null, publica: null, ligado: false, conta: null, salvoEm: null };
let relogio = null;

class ErroMercadoPagoPlanos extends Error {
  constructor(mensagem, status = 422, extra = {}) {
    super(mensagem);
    this.status = status;
    Object.assign(this, extra);
  }
}

// ---------------------------------------------------------------------
// Configuracao (CRM)
// ---------------------------------------------------------------------

function aplicar(dados, salvoEm = null) {
  estado = dados?.accessToken
    ? { token: dados.accessToken, publica: validarChavePublica(dados.publicKey, dados.accessToken).chave || null, ligado: dados.cobrarPlanos !== 'nao', conta: dados.conta || null, salvoEm }
    : { token: null, publica: null, ligado: false, conta: null, salvoEm: null };
}

/** Le do cofre e aplica. Falha de leitura mantem o que ja valia. */
async function carregar() {
  const { carregarCredencialPlataforma } = require('../credenciais');
  const cred = await carregarCredencialPlataforma(TIPO);
  let salvoEm = null;
  if (cred?.dados?.accessToken) {
    const linha = await prisma.credencial.findUnique({ where: { id: cred.id }, select: { atualizadoEm: true } });
    salvoEm = linha?.atualizadoEm || null;
  }
  aplicar(cred?.dados || null, salvoEm);
}

/** Boot da API e do worker: carrega e passa a recarregar sozinho. */
async function iniciar() {
  try { await carregar(); } catch (e) { console.error('[mp-planos] não deu pra ler a configuração do CRM:', e?.message); }
  if (!relogio) {
    relogio = setInterval(() => { carregar().catch((e) => console.error('[mp-planos] recarga falhou:', e?.message)); }, INTERVALO_MS);
    relogio.unref();
  }
}

/** Os planos estao sendo cobrados pelo Mercado Pago agora? */
function ligado() {
  return Boolean(estado.token && estado.ligado);
}

/** Chave de teste do Mercado Pago (nao e dinheiro de verdade). PURA. */
function chaveDeTeste(token) {
  return /^TEST-/.test(String(token || ''));
}

/** Formato de access token do Mercado Pago. PURA. */
function validarChave(token) {
  const t = String(token || '').trim();
  if (!t) return { erro: 'Cole a chave (Access Token) do Mercado Pago.' };
  if (!/^(APP_USR|TEST)-[A-Za-z0-9_-]{20,300}$/.test(t)) return { erro: 'Essa não parece uma chave do Mercado Pago. Ela começa com APP_USR-.' };
  return { ok: true, token: t };
}

/**
 * Chave PUBLICA do Mercado Pago (abre os campos do cartao no navegador). PURA.
 * So aceita o formato de chave publica: o Access Token (secreto) nunca passa
 * aqui, porque esta chave vai pro navegador de todo cliente.
 */
function validarChavePublica(chave, accessToken = null) {
  const c = String(chave || '').trim();
  if (!c) return { erro: 'Cole a Public Key do Mercado Pago.' };
  if (accessToken && c === String(accessToken).trim()) return { erro: 'Essa é a chave secreta (Access Token). Aqui vai a Public Key, que fica logo acima dela no Mercado Pago.' };
  if (!/^(APP_USR|TEST)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c)) {
    return { erro: 'Essa não parece uma Public Key do Mercado Pago. Ela começa com APP_USR- e é mais curta que o Access Token.' };
  }
  return { ok: true, chave: c };
}

/** Chave publica em uso (null = cartao nao disponivel). */
const chavePublica = () => (estado.token && estado.publica ? estado.publica : null);

/** O que o CRM mostra. Nunca devolve a chave. */
function situacao() {
  return {
    configurado: Boolean(estado.token),
    ligado: ligado(),
    teste: estado.token ? chaveDeTeste(estado.token) : null,
    conta: estado.conta,
    salvoEm: estado.salvoEm,
    // Cartao todo mes: so com a Public Key salva (mostra so o final dela).
    cartao: Boolean(chavePublica()),
    chavePublicaFinal: chavePublica() ? chavePublica().slice(-4) : null,
    // Endereco pra cadastrar no painel do Mercado Pago (avisos do cartao).
    urlAviso: urlAvisoGeral() || null,
  };
}

async function chamar(token, caminho, { metodo = 'GET', corpo, idempotencia } = {}) {
  let resp;
  try {
    resp = await fetchComRetentativa(`${BASE}${caminho}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(corpo ? { 'Content-Type': 'application/json' } : {}),
        ...(idempotencia ? { 'X-Idempotency-Key': idempotencia } : {}),
      },
      ...(corpo ? { body: JSON.stringify(corpo) } : {}),
    });
  } catch (e) {
    throw new ErroMercadoPagoPlanos('O Mercado Pago não respondeu. Tente de novo em instantes.', 502, { causa: e?.message });
  }
  const texto = await resp.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = null; }
  if (!resp.ok) {
    const recusada = resp.status === 401 || resp.status === 403;
    throw new ErroMercadoPagoPlanos(
      recusada ? 'O Mercado Pago recusou a chave. Confira se é o Access Token de produção da conta certa.' : 'O Mercado Pago recusou o pedido.',
      recusada ? 422 : 502,
      { statusMp: resp.status, detalhe: json?.message || null },
    );
  }
  return json;
}

/** De quem e a chave (pra o admin conferir antes de valer). */
async function consultarConta(token) {
  const eu = await chamar(token, '/users/me');
  return { id: eu?.id ? String(eu.id) : null, nome: eu?.nickname || [eu?.first_name, eu?.last_name].filter(Boolean).join(' ') || null, pais: eu?.site_id || null };
}

async function salvar({ accessToken, publicKey = null, ligar = true, criadoPorId = null }) {
  const v = validarChave(accessToken);
  if (v.erro) throw new ErroMercadoPagoPlanos(v.erro, 422, { campos: ['accessToken'] });
  if (chaveDeTeste(v.token) && process.env.NODE_ENV === 'production') {
    throw new ErroMercadoPagoPlanos('Essa é a chave de teste do Mercado Pago: com ela o Pix não é dinheiro de verdade. Use o Access Token de produção.', 422, { campos: ['accessToken'] });
  }
  // Public Key e opcional (sem ela, so Pix). Chave nova = conta que pode ser outra: a publica antiga nao e reaproveitada.
  let publica = null;
  if (publicKey !== null && publicKey !== undefined && String(publicKey).trim() !== '') {
    const p = validarChavePublica(publicKey, v.token);
    if (p.erro) throw new ErroMercadoPagoPlanos(p.erro, 422, { campos: ['publicKey'] });
    if (chaveDeTeste(p.chave) !== chaveDeTeste(v.token)) throw new ErroMercadoPagoPlanos('As duas chaves precisam ser do mesmo tipo (as duas de produção).', 422, { campos: ['publicKey'] });
    publica = p.chave;
  }
  const conta = await consultarConta(v.token);
  const { salvarCredencialPlataforma } = require('../credenciais');
  const payload = { accessToken: v.token, cobrarPlanos: ligar ? 'sim' : 'nao', conta, ...(publica ? { publicKey: publica } : {}) };
  const linha = await salvarCredencialPlataforma({ tipo: TIPO, nome: NOME, payload, criadoPorId });
  aplicar(payload, linha?.atualizadoEm || new Date());
  return situacao();
}

/** Salva (ou tira, com null) a Public Key sem mexer no Access Token. */
async function salvarChavePublica(publicKey, { criadoPorId = null } = {}) {
  const { carregarCredencialPlataforma, salvarCredencialPlataforma } = require('../credenciais');
  const cred = await carregarCredencialPlataforma(TIPO);
  if (!cred?.dados?.accessToken) throw new ErroMercadoPagoPlanos('Salve a chave do Mercado Pago primeiro.', 409);
  const payload = { ...cred.dados };
  delete payload.publicKey;
  if (publicKey !== null) {
    const p = validarChavePublica(publicKey, cred.dados.accessToken);
    if (p.erro) throw new ErroMercadoPagoPlanos(p.erro, 422, { campos: ['publicKey'] });
    if (chaveDeTeste(p.chave) && process.env.NODE_ENV === 'production') throw new ErroMercadoPagoPlanos('Essa é a Public Key de teste. Use a de produção.', 422, { campos: ['publicKey'] });
    payload.publicKey = p.chave;
  }
  const linha = await salvarCredencialPlataforma({ tipo: TIPO, nome: NOME, payload, criadoPorId });
  aplicar(payload, linha?.atualizadoEm || new Date());
  return situacao();
}

/** Liga ou desliga sem trocar a chave. */
async function definirLigado(ligar, { criadoPorId = null } = {}) {
  const { carregarCredencialPlataforma, salvarCredencialPlataforma } = require('../credenciais');
  const cred = await carregarCredencialPlataforma(TIPO);
  if (!cred?.dados?.accessToken) throw new ErroMercadoPagoPlanos('Salve a chave do Mercado Pago primeiro.', 409);
  const payload = { ...cred.dados, cobrarPlanos: ligar ? 'sim' : 'nao' };
  const linha = await salvarCredencialPlataforma({ tipo: TIPO, nome: NOME, payload, criadoPorId });
  aplicar(payload, linha?.atualizadoEm || new Date());
  return situacao();
}

async function remover() {
  await prisma.credencial.deleteMany({ where: { clienteId: null, tipo: TIPO } });
  aplicar(null);
  return situacao();
}

// ---------------------------------------------------------------------
// Fatura
// ---------------------------------------------------------------------

const referenciaDa = (faturaId) => `plano-${faturaId}`;
const daFatura = (fatura) => String(fatura?.cobrancaExternaId || '').startsWith(PREFIXO);
const aberta = (fatura) => fatura?.status === 'ABERTA' || fatura?.status === 'VENCIDA';

function urlAvisoGeral() {
  const base = String(process.env.API_URL_PUBLICA || '').replace(/\/$/, '');
  return /^https:\/\//.test(base) ? `${base}/webhooks/assinatura/mercado-pago` : undefined;
}

function urlAviso(faturaId) {
  const base = String(process.env.API_URL_PUBLICA || '').replace(/\/$/, '');
  if (!/^https:\/\//.test(base)) return undefined;
  return `${base}/webhooks/assinatura/mercado-pago?ref=${encodeURIComponent(faturaId)}`;
}

/** Este pagamento quita esta fatura? Referencia, aprovado e valor cheio. PURA. */
function pagamentoQuita(pg, fatura) {
  if (!pg || !fatura) return false;
  if (String(pg.external_reference || '') !== referenciaDa(fatura.id)) return false;
  if (pg.status !== 'approved') return false;
  return Math.round(Number(pg.transaction_amount) * 100) >= Math.round(Number(fatura.valor) * 100);
}

/** Pix ainda pagavel desta fatura (pra nao gerar outro a cada abertura da tela). PURA. */
function pixReaproveitavel(pg, fatura, agora = new Date()) {
  if (!pg || pg.status !== 'pending' || pg.payment_method_id !== 'pix') return false;
  if (String(pg.external_reference || '') !== referenciaDa(fatura.id)) return false;
  if (Math.round(Number(pg.transaction_amount) * 100) !== Math.round(Number(fatura.valor) * 100)) return false;
  if (!pg.point_of_interaction?.transaction_data?.qr_code) return false;
  const expira = pg.date_of_expiration ? new Date(pg.date_of_expiration).getTime() : 0;
  return expira - agora.getTime() > 10 * 60 * 1000;
}

/** O que a tela mostra do Pix. PURA. */
function pixDoPagamento(pg) {
  const td = pg?.point_of_interaction?.transaction_data || {};
  if (!td.qr_code) return null;
  return { copiaECola: td.qr_code, qrCode: td.qr_code_base64 ? `data:image/png;base64,${td.qr_code_base64}` : null, expiraEm: pg.date_of_expiration || null };
}

/** Pagamentos do Mercado Pago com a referencia desta fatura, do mais novo pro mais antigo. */
async function pagamentosDaFatura(faturaId) {
  const q = new URLSearchParams({ external_reference: referenciaDa(faturaId), sort: 'date_created', criteria: 'desc', limit: '20' });
  const r = await chamar(estado.token, `/v1/payments/search?${q}`);
  return Array.isArray(r?.results) ? r.results : [];
}

/**
 * Confere no Mercado Pago se a fatura foi paga e, se foi, da a baixa (uma
 * vez so: marcarFaturaPaga e idempotente) e avisa o cliente.
 * @returns {Promise<{fatura:Object|null, pagamentos:Object[], pagaAgora:boolean}>}
 */
async function conferirFatura(faturaId) {
  const fatura = await prisma.faturaAssinatura.findUnique({ where: { id: faturaId } });
  if (!fatura || !estado.token || !daFatura(fatura) || !aberta(fatura)) return { fatura, pagamentos: [], pagaAgora: false };
  const pagamentos = await pagamentosDaFatura(fatura.id);
  const pago = pagamentos.find((pg) => pagamentoQuita(pg, fatura));
  if (!pago) return { fatura, pagamentos, pagaAgora: false };

  const { marcarFaturaPaga } = require('./cobranca');
  const quando = pago.date_approved ? new Date(pago.date_approved) : new Date();
  const paga = await marcarFaturaPaga(fatura.id, Number.isNaN(quando.getTime()) ? new Date() : quando, { formaPagamento: 'PIX' });
  await prisma.faturaAssinatura.updateMany({ where: { id: fatura.id }, data: { cobrancaExternaId: `${PREFIXO}${pago.id}` } });
  const cliente = await prisma.cliente.findUnique({ where: { id: fatura.clienteId }, select: { periodoPagoAte: true } });
  const { avisar } = require('./avisos');
  const { textoPagamentoConfirmado } = require('./pagamentoFatura');
  await avisar(fatura.clienteId, { ...textoPagamentoConfirmado({ valor: fatura.valor, periodoPagoAte: cliente?.periodoPagoAte || null }), dados: { faturaId: fatura.id } })
    .catch((e) => console.error('[mp-planos] aviso de pagamento', fatura.id, e?.message));
  return { fatura: { ...paga, status: 'PAGA' }, pagamentos, pagaAgora: true };
}

/** Pix da fatura: reaproveita o que ainda vale ou gera um novo. */
async function pixDaFatura(fatura, pagamentos = []) {
  const vivo = pagamentos.find((pg) => pixReaproveitavel(pg, fatura));
  if (vivo) return pixDoPagamento(vivo);
  const cliente = await prisma.cliente.findUnique({ where: { id: fatura.clienteId }, select: { nome: true, email: true } });
  const pg = await chamar(estado.token, '/v1/payments', {
    metodo: 'POST',
    // Mesmo minuto = mesmo Pix (clique duplo nao gera dois).
    idempotencia: `${referenciaDa(fatura.id)}-${Math.floor(Date.now() / 60000)}`,
    corpo: {
      transaction_amount: Math.round(Number(fatura.valor) * 100) / 100,
      description: `Sellergy: plano de ${fatura.competencia}`,
      payment_method_id: 'pix',
      external_reference: referenciaDa(fatura.id),
      payer: { email: cliente?.email || 'sem-email@sellergy.app', first_name: cliente?.nome ? String(cliente.nome).slice(0, 60) : undefined },
      notification_url: urlAviso(fatura.id),
    },
  });
  await prisma.faturaAssinatura.updateMany({ where: { id: fatura.id, status: { in: ['ABERTA', 'VENCIDA'] } }, data: { cobrancaExternaId: `${PREFIXO}${pg.id}`, formaPagamento: 'PIX' } });
  return pixDoPagamento(pg);
}

/**
 * Esta fatura e paga pelo Mercado Pago? As que ja nasceram com Pix daqui,
 * e as sem cobranca externa enquanto o Mercado Pago estiver ligado.
 */
function cuidaDa(fatura) {
  if (daFatura(fatura)) return Boolean(estado.token);
  return !fatura?.cobrancaExternaId && ligado();
}

/**
 * Dados pra tela de pagamento (mesmo formato do Asaas, so com Pix).
 * @param {Object} local fatura do cliente
 * @param {{ so?: string|null, montar: Function }} opcoes `montar` = montarPagamento
 */
async function dadosDePagamento(local, { so = null, montar }) {
  const conferida = await conferirFatura(local.id);
  const fatura = conferida.fatura || local;
  const base = montar(fatura, null);
  if (!aberta(fatura) || !(Number(fatura.valor) > 0)) return base;
  if (so === 'status') return { ...base, formas: ['PIX'] };
  try {
    const pix = await pixDaFatura(fatura, conferida.pagamentos);
    return { ...base, formas: ['PIX'], pix, pixErro: pix ? null : 'O Pix não está disponível para esta fatura.' };
  } catch (e) {
    console.error('[mp-planos] pix', fatura.id, e?.statusMp || e?.status, e?.message, e?.detalhe || '');
    return { ...base, formas: ['PIX'], pixErro: 'Não foi possível gerar o Pix agora. Tente de novo em instantes.' };
  }
}

/** Aviso do Mercado Pago: so manda conferir a fatura da referencia. */
async function processarAviso({ query = {}, body = {} } = {}) {
  const ref = typeof query.ref === 'string' ? query.ref : '';
  if (UUID.test(ref)) {
    const r = await conferirFatura(ref);
    return { ok: true, pagaAgora: r.pagaAgora };
  }
  // Sem referencia de fatura: aviso da assinatura no cartao (mercadoPagoCartao.js).
  const texto = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
  const tipo = texto(body?.type) || texto(query.type) || texto(query.topic);
  const id = texto(body?.data?.id) || texto(query['data.id']) || texto(query.id);
  if (!tipo || !id) return { ok: true, ignorado: true };
  return require('./mercadoPagoCartao').processarAviso({ tipo, id });
}

/** Chamada a API com a chave da plataforma (pro cartao recorrente). */
function chamarApi(caminho, opcoes) {
  if (!estado.token) throw new ErroMercadoPagoPlanos('O Mercado Pago não está configurado.', 409);
  return chamar(estado.token, caminho, opcoes);
}

const temChave = () => Boolean(estado.token);

/** Rotina diaria: Pix pago que nem a tela nem o aviso pegaram. */
async function conferirAbertas() {
  if (!estado.token) return 0;
  const abertas = await prisma.faturaAssinatura.findMany({
    where: { status: { in: ['ABERTA', 'VENCIDA'] }, cobrancaExternaId: { startsWith: PREFIXO } },
    select: { id: true }, take: 200,
  });
  let pagas = 0;
  for (const f of abertas) {
    try {
      const r = await conferirFatura(f.id);
      if (r.pagaAgora) pagas += 1;
    } catch (e) {
      console.error('[mp-planos] conferir', f.id, e?.statusMp || e?.status, e?.message);
    }
  }
  return pagas;
}

module.exports = {
  PREFIXO, iniciar, carregar, ligado, situacao, salvar, definirLigado, remover, validarChave, chaveDeTeste,
  cuidaDa, daFatura, dadosDePagamento, conferirFatura, conferirAbertas, processarAviso,
  pagamentoQuita, pixReaproveitavel, pixDoPagamento, referenciaDa, ErroMercadoPagoPlanos, chamarApi, temChave,
  validarChavePublica, chavePublica, salvarChavePublica,
};
