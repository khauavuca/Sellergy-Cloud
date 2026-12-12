// =====================================================================
// ASAAS DA PLATAFORMA — cobra a mensalidade do Sellergy dos clientes.
// =====================================================================
// Nao confundir com adapters/pagamento/asaas.js, que usa a conta Asaas do
// TENANT pra cobrar o cliente final dele. Aqui a conta e a do Sellergy.
//
// Por que Asaas: assinatura recorrente nativa (Pix, boleto e cartao), pagina
// de pagamento hospedada por eles (o numero do cartao nunca passa pelo nosso
// servidor: fora do escopo PCI) e custo por transacao, sem mensalidade.
//
// Variaveis:
//   ASAAS_PLATAFORMA_API_KEY        chave da conta Asaas do Sellergy
//   ASAAS_PLATAFORMA_AMBIENTE       sandbox | producao   (padrao: sandbox)
//   ASAAS_PLATAFORMA_WEBHOOK_TOKEN  token que o Asaas manda no webhook
// Sem a chave, tudo aqui fica desligado e a cobranca volta ao modo manual
// (faturas locais + baixa pelo admin).
// =====================================================================

const { fetchComRetentativa } = require('../utils/httpSeguro');

const BASE = {
  producao: 'https://api.asaas.com/v3',
  sandbox: 'https://api-sandbox.asaas.com/v3',
};

const CICLO_ASAAS = { MENSAL: 'MONTHLY', ANUAL: 'YEARLY' };
const FORMAS = new Set(['PIX', 'CREDIT_CARD', 'BOLETO', 'UNDEFINED']);

function ativo() {
  return Boolean(process.env.ASAAS_PLATAFORMA_API_KEY);
}

function baseUrl() {
  return process.env.ASAAS_PLATAFORMA_AMBIENTE === 'producao' ? BASE.producao : BASE.sandbox;
}

class ErroAsaas extends Error {
  constructor(mensagem, status, detalhes) {
    super(mensagem);
    this.status = status;
    this.detalhes = detalhes;
    this.codigo = 'ASAAS_PLATAFORMA';
  }
}

const NOME_FORMA = { PIX: 'Pix', BOLETO: 'boleto', CREDIT_CARD: 'cartão' };

/**
 * O que dizer ao cliente quando o Asaas recusa a assinatura. Recusa da forma
 * de pagamento (ex.: Pix sem chave Pix na conta da plataforma) nao e defeito
 * passageiro: o cliente precisa escolher outra forma.
 * @returns {{ status:number, codigo:string, erro:string }}
 */
function erroParaCliente(e, forma) {
  const texto = String(e?.message || '');
  if (e?.status === 400 && /forma de pagamento|chave pix/i.test(texto)) {
    const nome = NOME_FORMA[forma];
    const outras = Object.keys(NOME_FORMA).filter((f) => f !== forma).map((f) => NOME_FORMA[f]).join(' ou ');
    return {
      status: 409,
      codigo: 'FORMA_INDISPONIVEL',
      erro: nome ? `O pagamento por ${nome} ainda não está disponível. Escolha ${outras}.` : 'Essa forma de pagamento ainda não está disponível. Escolha outra.',
    };
  }
  // 503 e nao 502: o Cloudflare troca o corpo de um 502 pela pagina dele.
  return { status: 503, codigo: 'PAGAMENTO_FORA', erro: 'Não conseguimos falar com o sistema de pagamento agora. Tente de novo em alguns minutos.' };
}

async function chamar(caminho, { metodo = 'GET', corpo } = {}) {
  if (!ativo()) throw new ErroAsaas('Cobranca automatica desligada (ASAAS_PLATAFORMA_API_KEY vazia).', 503);
  const resp = await fetchComRetentativa(`${baseUrl()}${caminho}`, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'sellergy-cloud',
      access_token: process.env.ASAAS_PLATAFORMA_API_KEY,
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  }, { timeoutMs: 15_000 });
  const texto = await resp.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = null; }
  if (!resp.ok) {
    // Nunca loga a chave; so a mensagem que o Asaas devolveu.
    const msg = json?.errors?.map((e) => e.description).join(' ') || `Asaas respondeu ${resp.status}`;
    throw new ErroAsaas(msg, resp.status, json?.errors || null);
  }
  return json;
}

function soDigitos(v) {
  return String(v || '').replace(/\D/g, '');
}

/** Cria (ou reaproveita) o cliente do Sellergy dentro do Asaas. */
async function criarCustomer({ nome, cpfCnpj, email, telefone, referencia }) {
  const corpo = {
    name: nome,
    cpfCnpj: soDigitos(cpfCnpj),
    email: email || undefined,
    mobilePhone: soDigitos(telefone) || undefined,
    externalReference: referencia,
    // O Asaas tambem manda e-mail de cobranca; o WhatsApp sai da nossa regua.
    notificationDisabled: false,
  };
  const r = await chamar('/customers', { metodo: 'POST', corpo });
  return r.id;
}

async function atualizarCustomer(customerId, { nome, cpfCnpj, email, telefone }) {
  await chamar(`/customers/${customerId}`, {
    metodo: 'POST',
    corpo: { name: nome, cpfCnpj: soDigitos(cpfCnpj), email: email || undefined, mobilePhone: soDigitos(telefone) || undefined },
  });
}

/**
 * Cria a assinatura recorrente. O Asaas gera cada cobranca sozinho e avisa
 * pelo webhook (PAYMENT_CREATED, PAYMENT_RECEIVED, PAYMENT_OVERDUE...).
 */
async function criarAssinatura({ customerId, valor, ciclo, forma, primeiroVencimento, descricao, referencia }) {
  if (!FORMAS.has(forma)) throw new ErroAsaas('Forma de pagamento invalida.', 422);
  const r = await chamar('/subscriptions', {
    metodo: 'POST',
    corpo: {
      customer: customerId,
      billingType: forma,
      value: Number(valor),
      nextDueDate: dataIso(primeiroVencimento),
      cycle: CICLO_ASAAS[ciclo] || 'MONTHLY',
      description: descricao,
      externalReference: referencia,
    },
  });
  return r.id;
}

/** Troca de plano/ciclo/forma. updatePendingPayments ajusta a cobranca em aberto. */
async function atualizarAssinatura(assinaturaId, { valor, ciclo, forma, descricao }) {
  const corpo = { updatePendingPayments: true };
  if (valor !== undefined) corpo.value = Number(valor);
  if (ciclo) corpo.cycle = CICLO_ASAAS[ciclo];
  if (forma) corpo.billingType = forma;
  if (descricao) corpo.description = descricao;
  await chamar(`/subscriptions/${assinaturaId}`, { metodo: 'POST', corpo });
}

/** Data da proxima cobranca da assinatura (ex.: mes gratis do cupom anual). */
async function atualizarProximoVencimento(assinaturaId, data) {
  await chamar(`/subscriptions/${assinaturaId}`, { metodo: 'POST', corpo: { nextDueDate: dataIso(data) } });
}

/** Muda o vencimento de uma cobranca ainda nao paga. */
async function atualizarVencimentoCobranca(pagamentoId, data) {
  await chamar(`/payments/${pagamentoId}`, { metodo: 'POST', corpo: { dueDate: dataIso(data) } });
}

/** Estorno integral da cobranca (Pix e cartao; boleto o Asaas pode recusar). */
async function estornarCobranca(pagamentoId, { descricao } = {}) {
  return chamar(`/payments/${pagamentoId}/refund`, { metodo: 'POST', corpo: { description: descricao || undefined } });
}

/** Agenda a nota fiscal de servico da cobranca (exige o cadastro na prefeitura no Asaas). */
async function emitirNotaFiscal(corpo) {
  return chamar('/invoices', { metodo: 'POST', corpo });
}

async function consultarNotaFiscal(notaId) {
  return chamar(`/invoices/${notaId}`);
}

/** Cancela a nota (agendada ou autorizada). A prefeitura pode negar. */
async function cancelarNotaFiscal(notaId) {
  return chamar(`/invoices/${notaId}/cancel`, { metodo: 'POST' });
}

/** Tipo de empresa (MEI etc.) e cidade da conta da plataforma. */
async function informacoesComerciais() {
  return chamar('/myAccount/commercialInfo');
}

/** Cadastro fiscal (404 = ainda nao fez). */
async function informacoesFiscais() {
  return chamar('/fiscalInfo');
}

/** Codigos de tributacao nacional ou NBS, pra ajudar a preencher no CRM. */
const LISTA_FISCAL = {
  servico: 'federalServiceCodes', cst: 'taxSituationCodes', classificacao: 'taxClassificationCodes', indicador: 'operationIndicatorCodes',
};
async function buscarCodigosFiscais(tipo, busca) {
  const texto = String(busca || '').trim().slice(0, 80);
  const q = encodeURIComponent(texto);
  const caminho = tipo === 'nbs'
    ? `/fiscalInfo/nbsCodes?limit=20&codeDescription=${q}`
    : `/fiscalInfo/${LISTA_FISCAL[tipo] || LISTA_FISCAL.servico}?limit=20&${/^\d+$/.test(texto) ? 'code' : 'description'}=${q}`;
  const r = await chamar(caminho);
  return (r?.data || []).map((x) => (tipo === 'nbs'
    ? { codigo: x.nbsCode, descricao: String(x.codeDescription || '').replace(/^[\d.]+\s*-\s*/, '') }
    : { codigo: x.code, descricao: x.description, ...(x.taxSituation?.code ? { cst: x.taxSituation.code } : {}) }));
}

async function cancelarAssinatura(assinaturaId) {
  await chamar(`/subscriptions/${assinaturaId}`, { metodo: 'DELETE' });
}

/** Cobrancas da assinatura (a mais proxima primeiro). */
async function cobrancasDaAssinatura(assinaturaId) {
  const r = await chamar(`/subscriptions/${assinaturaId}/payments?limit=10`);
  return (r?.data || []).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
}

async function obterAssinatura(assinaturaId) {
  return chamar(`/subscriptions/${assinaturaId}`);
}

async function obterCobranca(pagamentoId) {
  return chamar(`/payments/${encodeURIComponent(pagamentoId)}`);
}

/** QR Code e copia e cola do Pix de uma cobranca. */
async function pixDaCobranca(pagamentoId) {
  return chamar(`/payments/${encodeURIComponent(pagamentoId)}/pixQrCode`);
}

/** Linha digitavel do boleto de uma cobranca. */
async function boletoDaCobranca(pagamentoId) {
  return chamar(`/payments/${pagamentoId}/identificationField`);
}

function dataIso(d) {
  const x = new Date(d);
  // Data no fuso do processo (TZ=America/Sao_Paulo na imagem), sem hora.
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

module.exports = {
  ativo,
  criarCustomer,
  atualizarCustomer,
  criarAssinatura,
  atualizarAssinatura,
  atualizarProximoVencimento,
  estornarCobranca,
  emitirNotaFiscal,
  consultarNotaFiscal,
  cancelarNotaFiscal,
  informacoesComerciais,
  informacoesFiscais,
  buscarCodigosFiscais,
  atualizarVencimentoCobranca,
  cancelarAssinatura,
  cobrancasDaAssinatura,
  obterCobranca,
  obterAssinatura,
  pixDaCobranca,
  boletoDaCobranca,
  dataIso,
  ErroAsaas,
  erroParaCliente,
  FORMAS,
};
