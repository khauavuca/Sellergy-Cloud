// =====================================================================
// WEBHOOK DO ASAAS DA PLATAFORMA — mensalidade do Sellergy.
// =====================================================================
// POST /webhooks/assinatura/asaas
//
// Seguranca:
//   - token fixo no header `asaas-access-token`, comparado em tempo constante;
//     sem ASAAS_PLATAFORMA_WEBHOOK_TOKEN configurado a rota RECUSA tudo
//     (falha fechada: nunca aceita evento sem conferir quem mandou);
//   - nao confia no corpo: busca a cobranca de novo na API do Asaas pelo id;
//   - idempotente: cada evento processado fica em EventoWebhookAssinatura.
// =====================================================================

const crypto = require('crypto');
const prisma = require('../prisma');
const asaas = require('./asaasPlataforma');

const EVENTOS_DE_COBRANCA = new Set([
  'PAYMENT_CREATED', 'PAYMENT_UPDATED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_REFUNDED', 'PAYMENT_RESTORED',
  // Cartao recusado: a cobranca continua aberta, so avisamos.
  'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS',
  // Estorno por contestacao: a cobranca volta a nao estar paga.
  'PAYMENT_CHARGEBACK_REQUESTED',
]);
const EVENTOS_CARTAO_RECUSADO = new Set(['PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS']);

function tokenConfere(recebido) {
  const esperado = process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN;
  if (!esperado || !recebido) return false;
  const a = crypto.createHash('sha256').update(String(recebido)).digest();
  const b = crypto.createHash('sha256').update(String(esperado)).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Token do webhook "status da conta" de UMA subconta: derivado do token da
 * plataforma e do id da conta. A subconta e do lojista (ele enxerga a propria
 * configuracao no Asaas): com um token so dela, quem le nao consegue se passar
 * pela plataforma nem por outra conta. PURA.
 */
function tokenDaSubconta(contaId, tokenPlataforma = process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN) {
  if (!contaId || !tokenPlataforma) return null;
  return crypto.createHmac('sha256', String(tokenPlataforma)).update(`conta-recebimento:${contaId}`).digest('hex');
}

function iguais(recebido, esperado) {
  if (!esperado || !recebido) return false;
  const a = crypto.createHash('sha256').update(String(recebido)).digest();
  const b = crypto.createHash('sha256').update(String(esperado)).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Evento de status de conta: vale o token proprio da subconta (?conta=) ou,
 * pras contas abertas antes, o da plataforma (o atual ou o anterior, em
 * ASAAS_PLATAFORMA_WEBHOOK_TOKEN_ANTERIOR, depois de girar o token). O efeito
 * desse evento e so reconsultar o status na API.
 */
function tokenDeContaConfere(recebido, query) {
  const contaId = typeof query?.conta === 'string' && /^[0-9a-f-]{36}$/i.test(query.conta) ? query.conta : null;
  if (contaId && iguais(recebido, tokenDaSubconta(contaId))) return true;
  if (iguais(recebido, process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN)) return true;
  return iguais(recebido, process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN_ANTERIOR);
}

function idDoEvento(body) {
  if (body?.id) return String(body.id);
  const p = body?.payment || {};
  return `${body?.event}:${p.id}:${p.status}:${p.dateCreated || ''}`;
}

async function acharCliente(pagamento) {
  const ors = [];
  if (pagamento.subscription) ors.push({ asaasAssinaturaId: pagamento.subscription });
  if (pagamento.customer) ors.push({ asaasCustomerId: pagamento.customer });
  if (!ors.length) return null;
  return prisma.cliente.findFirst({ where: { OR: ors }, select: { id: true } });
}

/**
 * @returns {Promise<{ status: number, corpo: object }>}
 */
async function processarWebhook({ headers, body, query }) {
  if (!process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN) return { status: 503, corpo: { erro: 'webhook nao configurado' } };
  const ehStatusDeConta = typeof body?.event === 'string' && body.event.startsWith('ACCOUNT_STATUS_');
  const recebido = headers['asaas-access-token'];
  // Cobranca da mensalidade: so o token da plataforma. Token de subconta
  // (que o lojista enxerga) nunca vale aqui.
  if (ehStatusDeConta ? !tokenDeContaConfere(recebido, query) : !tokenConfere(recebido)) {
    return { status: 401, corpo: { erro: 'token invalido' } };
  }
  // Status da conta de recebimento (subconta aberta pela plataforma): o
  // status e reconsultado na API com a chave da subconta, entao reentrega e
  // evento fora de ordem nao fazem mal. Ver pagamentos/contaRecebimento.js.
  if (ehStatusDeConta) {
    return require('../pagamentos/contaRecebimento').processarEventoConta({ body, query });
  }
  if (!body?.event || !body?.payment?.id) return { status: 200, corpo: { ok: true, ignorado: 'sem cobranca' } };
  // O id entra na URL da consulta ao Asaas: so o formato de id, sem caminho.
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(body.payment.id))) return { status: 200, corpo: { ok: true, ignorado: 'id invalido' } };
  if (!EVENTOS_DE_COBRANCA.has(body.event)) return { status: 200, corpo: { ok: true, ignorado: body.event } };

  // Sem a chave da plataforma nao da pra conferir a cobranca na API. Em
  // producao o corpo recebido nunca vale como prova de pagamento: recusa e o
  // Asaas reenvia depois.
  if (!asaas.ativo() && process.env.NODE_ENV === 'production') {
    return { status: 503, corpo: { erro: 'Cobrança da plataforma indisponível.' } };
  }

  const idEvento = idDoEvento(body).slice(0, 190);
  // createMany + skipDuplicates: evento repetido nao vira erro no log.
  const novo = await prisma.eventoWebhookAssinatura.createMany({ data: [{ id: idEvento, evento: body.event }], skipDuplicates: true });
  if (novo.count === 0) return { status: 200, corpo: { ok: true, repetido: true } };

  try {
    // Fonte da verdade: a API, nao o corpo recebido.
    const pg = asaas.ativo() ? await asaas.obterCobranca(body.payment.id) : body.payment;
    const cliente = await acharCliente(pg);
    if (!cliente) return { status: 200, corpo: { ok: true, ignorado: 'cliente desconhecido' } };

    // statusAnterior vem da fatura que a cobranca realmente casou (pelo id ou
    // pela competencia); cobranca ignorada nunca conta como "paga agora".
    const { aplicarCobranca, avisarCartaoRecusado } = require('./pagamentoFatura');
    const fatura = await aplicarCobranca(cliente.id, pg);
    // O evento ja e unico (tabela acima): o aviso de recusa sai uma vez so.
    if (EVENTOS_CARTAO_RECUSADO.has(body.event) && !fatura.ignorada && fatura.status !== 'PAGA') await avisarCartaoRecusado(cliente.id, fatura);
    return { status: 200, corpo: { ok: true } };
  } catch (e) {
    // Libera o evento pra o Asaas reenviar.
    await prisma.eventoWebhookAssinatura.delete({ where: { id: idEvento } }).catch(() => {});
    throw e;
  }
}

module.exports = { processarWebhook, tokenConfere, idDoEvento, tokenDaSubconta, tokenDeContaConfere };
