// =====================================================================
// PLANOS DO SELLERGY NO CARTAO DE CREDITO, TODO MES (MERCADO PAGO)
// =====================================================================
// Complementa mercadoPagoPlanos.js (Pix por fatura). O cliente cadastra o
// cartao UMA vez, dentro do Sellergy, e o Mercado Pago cobra sozinho a cada
// mes (ou a cada 12 meses no anual): "assinatura sem plano associado",
// POST /preapproval ja autorizada.
//
// O CARTAO NUNCA PASSA POR AQUI: numero, validade e codigo sao digitados em
// campos do proprio Mercado Pago (iframes do Card Payment Brick, abertos com
// a chave publica). O navegador troca isso por um token de uso unico, e e so
// esse token que o servidor recebe, repassa ao Mercado Pago e esquece (nao e
// gravado nem escrito em log).
//
// As faturas continuam nascendo aqui (cobranca.js, modo manual). Cada cobranca
// aprovada no cartao da baixa na fatura em aberto mais antiga do cliente; se
// nao ha fatura em aberto, ela paga a do proximo ciclo. Um pagamento do
// Mercado Pago so da baixa uma vez: o id dele fica gravado na fatura, com
// indice unico no banco (ver a migracao mp_cartao_recorrente).
//
// SEGURANCA: o aviso do Mercado Pago so diz "confira"; tudo e lido de novo na
// API com a chave da plataforma. Sem aviso configurado, a rotina diaria e a
// tela Meu plano conferem do mesmo jeito.
//
// A assinatura la so e esquecida aqui depois de o Mercado Pago confirmar que
// ela foi cancelada: id apagado com assinatura viva = cartao cobrado sem
// ninguem ver.
// =====================================================================

const prisma = require('../prisma');
const mp = require('./mercadoPagoPlanos');

const PREFIXO_CARTAO = `${mp.PREFIXO}cartao:`;
const ID_MP = /^[A-Za-z0-9]{6,64}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/;
// Token de cartao do Mercado Pago: uso unico, sem nenhum dado do cartao.
const TOKEN_CARTAO = /^[A-Za-z0-9_-]{16,64}$/;
const ABERTAS = ['ABERTA', 'VENCIDA'];
// mpAssinaturaStatus enquanto um cadastro esta em andamento (trava por cliente).
const CRIANDO = 'criando:';
// Cadastro que falhou sem resposta do Mercado Pago: a rotina procura sobra la.
const CONFERIR = 'conferir';
const TRAVA_MS = 2 * 60 * 1000;

const centavos = (v) => Math.round(Number(v) * 100);
const referenciaDo = (clienteId) => `assinatura-${clienteId}`;

/** Situacao do cartao pra tela, a partir do status da assinatura no Mercado Pago. PURA. */
function situacaoDoCartao(status) {
  if (status === 'authorized') return 'ATIVO';
  if (status === 'pending') return 'PENDENTE';
  if (status === 'paused') return 'PAUSADO';
  return null;
}

/** Cobranca do cartao que entrou de verdade. PURA. */
function cobrancaAprovada(ap) {
  return Boolean(ap && ap.payment && ap.payment.id && ap.payment.status === 'approved' && centavos(ap.transaction_amount) > 0);
}

/** Fatura que o cartao pode quitar: sem cobranca de outro lugar (Asaas). PURA. */
function faturaDoMercadoPago(f) {
  return !f?.cobrancaExternaId || String(f.cobrancaExternaId).startsWith(mp.PREFIXO);
}

/**
 * Fatura que este valor quita: a em aberto mais antiga que cabe no valor. PURA.
 * @param {Array<{id:string, valor:number, vencimento:Date}>} abertas
 */
function faturaParaOValor(abertas, valor) {
  const cabe = (abertas || []).filter((f) => centavos(valor) >= centavos(f.valor));
  cabe.sort((a, b) => new Date(a.vencimento) - new Date(b.vencimento));
  return cabe[0] || null;
}

/** Corpo do POST /preapproval (ja autorizada, com o token do cartao). PURA. */
function corpoDaAssinatura({ clienteId, valor, ciclo, descricao, inicio, email, token, voltaPara, agora = new Date() }) {
  const comeca = inicio && new Date(inicio).getTime() - agora.getTime() > 60 * 60 * 1000 ? new Date(inicio) : null;
  return {
    reason: String(descricao || 'Sellergy Cloud').slice(0, 60),
    external_reference: referenciaDo(clienteId),
    payer_email: email,
    card_token_id: token,
    back_url: voltaPara,
    status: 'authorized',
    auto_recurring: {
      frequency: ciclo === 'ANUAL' ? 12 : 1,
      frequency_type: 'months',
      transaction_amount: centavos(valor) / 100,
      currency_id: 'BRL',
      // Assinou no teste (ou com periodo pago sobrando): so cobra quando ele acaba.
      ...(comeca ? { start_date: comeca.toISOString() } : {}),
    },
  };
}

/** Recusa do Mercado Pago ao cartao vira mensagem pro cliente (sem detalhe tecnico). */
function erroDoCartao(e) {
  if ([400, 402, 404, 422].includes(e?.statusMp)) {
    return new mp.ErroMercadoPagoPlanos('O Mercado Pago não aceitou este cartão. Confira os dados ou tente outro cartão de crédito.', 422, { codigo: 'CARTAO_RECUSADO', statusMp: e.statusMp, detalhe: e.detalhe });
  }
  return e;
}

function voltaPara() {
  const base = require('../utils/emailModelo').baseUrlApp();
  if (!/^https:\/\//.test(base)) throw new mp.ErroMercadoPagoPlanos('O endereço do sistema não está configurado para o cartão.', 503);
  return `${base}/app/plano`;
}

const caminho = (id) => `/preapproval/${encodeURIComponent(id)}`;

async function lerAssinatura(id) {
  return mp.chamarApi(caminho(id));
}

/**
 * Cancela no Mercado Pago e so volta `true` com a confirmacao de la.
 * 404 = nao existe nesta conta (nada a cobrar por aqui): segue, com registro.
 */
async function encerrarNoMercadoPago(id) {
  try {
    const r = await mp.chamarApi(caminho(id), { metodo: 'PUT', corpo: { status: 'cancelled' } });
    if (r?.status === 'cancelled') return true;
  } catch (e) {
    if (e?.statusMp === 404) {
      console.error('[mp-cartao] assinatura', id, 'não existe nesta conta do Mercado Pago (chave trocada?)');
      return true;
    }
    if (e?.statusMp !== 400) throw e;
  }
  // 400 ou resposta sem status: confere se ja estava cancelada.
  const atual = await lerAssinatura(id);
  if (atual?.status === 'cancelled') return true;
  throw new mp.ErroMercadoPagoPlanos('O Mercado Pago não confirmou o cancelamento da cobrança no cartão. Tente de novo em instantes.', 502);
}

/**
 * Assinaturas vivas deste cliente no Mercado Pago que nao sao a guardada aqui
 * (sobra de um cadastro que deu erro no meio). So mexe no que tem a
 * referencia exata do cliente.
 */
async function encerrarSobras(clienteId, manterId = null) {
  const ref = referenciaDo(clienteId);
  const q = new URLSearchParams({ q: ref, status: 'authorized,paused,pending', limit: '50' });
  const r = await mp.chamarApi(`/preapproval/search?${q}`);
  const sobras = (Array.isArray(r?.results) ? r.results : []).filter((s) => s?.id && s.external_reference === ref && String(s.id) !== String(manterId || ''));
  for (const s of sobras) {
    console.error('[mp-cartao] encerrando assinatura que sobrou no Mercado Pago', s.id, 'cliente', clienteId);
    await encerrarNoMercadoPago(String(s.id));
  }
  return sobras.length;
}

/**
 * Trava de cadastro por cliente (API e worker sao processos diferentes: a
 * trava fica no banco). Devolve o status anterior, pra restaurar.
 */
async function travar(clienteId, c, agora) {
  const anterior = c.mpAssinaturaStatus || null;
  if (anterior && anterior.startsWith(CRIANDO) && agora.getTime() - Number(anterior.slice(CRIANDO.length)) < TRAVA_MS) {
    throw new mp.ErroMercadoPagoPlanos('Já tem um cadastro de cartão em andamento. Aguarde um instante.', 409);
  }
  const pegou = await prisma.cliente.updateMany({ where: { id: clienteId, mpAssinaturaStatus: anterior }, data: { mpAssinaturaStatus: `${CRIANDO}${agora.getTime()}` } });
  if (pegou.count !== 1) throw new mp.ErroMercadoPagoPlanos('Já tem um cadastro de cartão em andamento. Aguarde um instante.', 409);
  return anterior && anterior.startsWith(CRIANDO) ? null : anterior;
}

/**
 * Troca de plano de quem ja paga no cartao: mesmo ciclo so acerta o valor;
 * ciclo diferente encerra a cobranca antiga (o cartao e cadastrado de novo).
 * @returns {Promise<{ situacao: 'ATIVO'|null }>}
 */
async function manterCartao(clienteId) {
  const { valorDaFatura } = require('./cobranca');
  const c = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { plano: true, mensalidade: true, cicloAssinatura: true, mpAssinaturaId: true } });
  if (!c?.mpAssinaturaId) return { situacao: null };
  const valor = valorDaFatura(c);
  const frequencia = c.cicloAssinatura === 'ANUAL' ? 12 : 1;
  const atual = await lerAssinatura(c.mpAssinaturaId);
  const mesmaFrequencia = Number(atual?.auto_recurring?.frequency) === frequencia && atual?.auto_recurring?.frequency_type === 'months';
  if (atual?.status === 'authorized' && mesmaFrequencia) {
    if (centavos(atual.auto_recurring.transaction_amount) !== centavos(valor)) {
      await mp.chamarApi(caminho(c.mpAssinaturaId), { metodo: 'PUT', corpo: { auto_recurring: { transaction_amount: centavos(valor) / 100, currency_id: 'BRL' } } });
    }
    await prisma.cliente.update({ where: { id: clienteId }, data: { mpAssinaturaStatus: 'authorized', formaPagamento: 'CREDIT_CARD' } });
    return { situacao: 'ATIVO' };
  }
  if (atual?.status !== 'cancelled') await encerrarNoMercadoPago(c.mpAssinaturaId);
  await prisma.cliente.updateMany({ where: { id: clienteId, mpAssinaturaId: c.mpAssinaturaId }, data: { mpAssinaturaId: null, mpAssinaturaStatus: null } });
  return { situacao: null };
}

/**
 * Cadastra (ou troca) o cartao do cliente com o token gerado no navegador
 * pelos campos do Mercado Pago. O token e de uso unico e nao e guardado.
 * @param {{ token: string, emailPagador?: string }} dados
 * @returns {Promise<{ situacao: 'ATIVO' }>}
 */
async function ativarCartao(clienteId, { token, emailPagador, agora = new Date() } = {}) {
  if (!mp.ligado() || !mp.chavePublica()) throw new mp.ErroMercadoPagoPlanos('A cobrança no cartão não está disponível agora.', 409);
  if (typeof token !== 'string' || !TOKEN_CARTAO.test(token)) throw new mp.ErroMercadoPagoPlanos('Não foi possível ler o cartão. Preencha os dados de novo.', 422, { campos: ['token'] });
  const { valorDaFatura, descricaoAssinatura } = require('./cobranca');
  const c = await prisma.cliente.findUnique({
    where: { id: clienteId },
    select: {
      id: true, email: true, plano: true, mensalidade: true, cicloAssinatura: true, proximaCobrancaEm: true, statusAssinatura: true,
      mpAssinaturaId: true, mpAssinaturaStatus: true, asaasAssinaturaId: true,
    },
  });
  if (!c) throw Object.assign(new Error('Cliente nao encontrado.'), { code: 'P2025' });
  if (['TRIAL', 'CANCELADA'].includes(c.statusAssinatura)) throw new mp.ErroMercadoPagoPlanos('Escolha um plano antes de cadastrar o cartão.', 409);
  // Ja e cobrado pelo Asaas: dois lugares cobrando o mesmo plano, nunca.
  if (c.asaasAssinaturaId) throw new mp.ErroMercadoPagoPlanos('Sua assinatura é cobrada por outro meio. Para pagar no cartão, escolha o plano de novo em Trocar.', 409);
  const email = String(emailPagador || c.email || '').trim().toLowerCase();
  if (!EMAIL.test(email)) throw new mp.ErroMercadoPagoPlanos('Informe um e-mail válido.', 422, { campos: ['emailCartao'] });

  const valor = valorDaFatura(c);
  const frequencia = c.cicloAssinatura === 'ANUAL' ? 12 : 1;
  const anterior = await travar(clienteId, c, agora);
  // Ao sair: grava o que valer. `incerto` = o Mercado Pago pode ter criado sem responder.
  let final = { mpAssinaturaStatus: anterior };
  try {
    if (c.mpAssinaturaId) {
      const atual = await lerAssinatura(c.mpAssinaturaId);
      const mesmaFrequencia = Number(atual?.auto_recurring?.frequency) === frequencia && atual?.auto_recurring?.frequency_type === 'months';
      // Ja cobra no cartao, no mesmo ciclo: so troca o cartao (e acerta o valor).
      if (atual?.status === 'authorized' && mesmaFrequencia) {
        await mp.chamarApi(caminho(c.mpAssinaturaId), {
          metodo: 'PUT', corpo: { card_token_id: token, auto_recurring: { transaction_amount: centavos(valor) / 100, currency_id: 'BRL' } },
        }).catch((e) => Promise.reject(erroDoCartao(e)));
        final = { mpAssinaturaStatus: 'authorized', formaPagamento: 'CREDIT_CARD' };
        return { situacao: 'ATIVO' };
      }
    }
    // Sobra de tentativa anterior (criada la sem a resposta chegar aqui).
    await encerrarSobras(clienteId, c.mpAssinaturaId);

    // Quando comeca a cobrar: no vencimento da fatura em aberto mais antiga, ou
    // na proxima cobranca. Data que ja passou = cobra assim que cadastrar.
    const aberta = await prisma.faturaAssinatura.findFirst({ where: { clienteId, status: { in: ABERTAS } }, orderBy: { vencimento: 'asc' }, select: { vencimento: true } });
    const inicio = aberta?.vencimento || c.proximaCobrancaEm || null;
    let nova;
    try {
      nova = await mp.chamarApi('/preapproval', {
        metodo: 'POST',
        // Mesmo token = mesmo pedido (reenvio nao cria duas).
        idempotencia: `${referenciaDo(clienteId)}-${token}`,
        corpo: corpoDaAssinatura({ clienteId, valor, ciclo: c.cicloAssinatura, descricao: descricaoAssinatura(c.plano, c.cicloAssinatura), inicio, email, token, voltaPara: voltaPara(), agora }),
      });
    } catch (e) {
      const recusa = erroDoCartao(e);
      // Sem resposta clara: pode ter criado la. A rotina procura e encerra a sobra.
      if (recusa === e && !c.mpAssinaturaId) final = { mpAssinaturaStatus: CONFERIR };
      throw recusa;
    }
    if (!nova?.id || nova.status !== 'authorized') {
      // Nao ficou autorizada: nao deixa assinatura solta la.
      if (nova?.id) await encerrarNoMercadoPago(String(nova.id)).catch(() => { final = { mpAssinaturaStatus: c.mpAssinaturaId ? anterior : CONFERIR }; });
      throw new mp.ErroMercadoPagoPlanos('O Mercado Pago não aceitou este cartão. Confira os dados ou tente outro cartão de crédito.', 422, { codigo: 'CARTAO_RECUSADO' });
    }
    final = { mpAssinaturaId: String(nova.id), mpAssinaturaStatus: 'authorized', formaPagamento: 'CREDIT_CARD' };
    // So depois da nova valer a antiga (pausada, de outro ciclo) e encerrada.
    if (c.mpAssinaturaId && c.mpAssinaturaId !== String(nova.id)) {
      await encerrarNoMercadoPago(c.mpAssinaturaId).catch((e) => {
        console.error('[mp-cartao] encerrar a antiga', c.mpAssinaturaId, e?.statusMp || e?.status, e?.message);
        // Fica pra rotina encerrar (a nova ja e a guardada).
        final.mpAssinaturaStatus = 'authorized';
      });
    }
  } finally {
    await prisma.cliente.update({ where: { id: clienteId }, data: final });
  }
  const { avisar } = require('./avisos');
  await avisar(clienteId, {
    titulo: 'Cartão cadastrado',
    mensagem: 'Seu cartão foi cadastrado. A partir de agora a mensalidade do Sellergy é cobrada nele automaticamente pelo Mercado Pago.',
    whatsapp: false,
  }).catch((e) => console.error('[mp-cartao] aviso de cartão', e?.message));
  return { situacao: 'ATIVO' };
}

/**
 * Para de cobrar no cartao. As proximas faturas voltam a ser pagas por Pix.
 * So esquece a assinatura depois de o Mercado Pago confirmar o cancelamento.
 */
async function cancelarCartao(clienteId) {
  const c = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { mpAssinaturaId: true, mpAssinaturaStatus: true, formaPagamento: true } });
  if (!c?.mpAssinaturaId) {
    // Cadastro que ficou incerto: procura sobra la antes de dar por encerrado.
    if (c?.mpAssinaturaStatus === CONFERIR && mp.temChave()) {
      await encerrarSobras(clienteId);
      await prisma.cliente.updateMany({ where: { id: clienteId, mpAssinaturaStatus: CONFERIR }, data: { mpAssinaturaStatus: null } });
    }
    return false;
  }
  if (!mp.temChave()) {
    throw new mp.ErroMercadoPagoPlanos('Não foi possível encerrar a cobrança no cartão agora. Fale com o suporte.', 409, { codigo: 'MP_SEM_CHAVE' });
  }
  await encerrarNoMercadoPago(c.mpAssinaturaId);
  await prisma.cliente.updateMany({
    where: { id: clienteId, mpAssinaturaId: c.mpAssinaturaId },
    data: { mpAssinaturaId: null, mpAssinaturaStatus: null, ...(c.formaPagamento === 'CREDIT_CARD' ? { formaPagamento: 'PIX' } : {}) },
  });
  return true;
}

/** Mensalidade mudou (fim de cupom, ajuste no CRM): acerta o valor no cartao. */
async function acertarValor(clienteId) {
  const { valorDaFatura } = require('./cobranca');
  const c = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { plano: true, mensalidade: true, cicloAssinatura: true, mpAssinaturaId: true } });
  if (!c?.mpAssinaturaId || !mp.temChave()) return false;
  await mp.chamarApi(caminho(c.mpAssinaturaId), { metodo: 'PUT', corpo: { auto_recurring: { transaction_amount: centavos(valorDaFatura(c)) / 100, currency_id: 'BRL' } } });
  return true;
}

/** Cobrancas que o Mercado Pago ja fez (ou tentou) nesta assinatura. */
async function cobrancasDaAssinatura(assinaturaId) {
  const todas = [];
  // 15 por pagina e o teto de la; 8 paginas cobrem 10 anos de mensalidade.
  for (let pagina = 0; pagina < 8; pagina += 1) {
    const q = new URLSearchParams({ preapproval_id: assinaturaId, limit: '15', offset: String(pagina * 15) });
    const r = await mp.chamarApi(`/authorized_payments/search?${q}`);
    const lote = Array.isArray(r?.results) ? r.results : [];
    todas.push(...lote);
    if (lote.length < 15) break;
  }
  return todas;
}

/**
 * Da baixa com uma cobranca aprovada do cartao. Cada pagamento so vale uma
 * vez: o id dele e gravado na fatura e o banco nao aceita o mesmo em duas.
 * @returns {Promise<boolean>} true quando uma fatura virou paga agora
 */
async function aplicarCobranca(clienteId, ap) {
  if (!cobrancaAprovada(ap)) return false;
  const marca = `${PREFIXO_CARTAO}${ap.payment.id}`;
  const { gerarFatura, marcarFaturaPaga } = require('./cobranca');
  const quando = ap.payment.date_approved || ap.debit_date || ap.last_modified;
  const data = quando ? new Date(quando) : new Date();
  const pagaEm = Number.isNaN(data.getTime()) ? new Date() : data;

  const usada = await prisma.faturaAssinatura.findFirst({ where: { cobrancaExternaId: marca }, select: { id: true, status: true, clienteId: true } });
  let alvo = null;
  if (usada) {
    // Ja marcada e paga: nada a fazer. Marcada e ainda aberta (a baixa caiu no
    // meio da outra vez): termina a baixa.
    if (usada.clienteId !== clienteId || !ABERTAS.includes(usada.status)) return false;
    alvo = await prisma.faturaAssinatura.findUnique({ where: { id: usada.id } });
  } else {
    const abertas = (await prisma.faturaAssinatura.findMany({ where: { clienteId, status: { in: ABERTAS } }, select: { id: true, valor: true, vencimento: true, cobrancaExternaId: true } }))
      .filter(faturaDoMercadoPago);
    alvo = faturaParaOValor(abertas, ap.transaction_amount);
    if (!alvo && abertas.length) {
      // Valor menor que a fatura em aberto: nao da baixa sozinho (o suporte ve).
      console.error('[mp-cartao] cobrança', ap.id, 'aprovada com valor menor que a fatura em aberto do cliente', clienteId);
      return false;
    }
    if (!alvo) {
      // Nada em aberto (o cartao cobrou antes da fatura nascer): paga o proximo ciclo.
      const c = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true, plano: true, mensalidade: true, cicloAssinatura: true, proximaCobrancaEm: true, statusAssinatura: true, asaasAssinaturaId: true } });
      if (!c?.proximaCobrancaEm || c.asaasAssinaturaId || !['ATIVA', 'ATRASADA', 'AGUARDANDO_PAGAMENTO'].includes(c.statusAssinatura)) {
        console.error('[mp-cartao] cobrança', ap.id, 'aprovada sem fatura para dar baixa, cliente', clienteId);
        return false;
      }
      // Outro processo pode ter dado esta baixa enquanto isso: confere de novo antes de criar fatura.
      if (await prisma.faturaAssinatura.findFirst({ where: { cobrancaExternaId: marca }, select: { id: true } })) return false;
      const nova = await gerarFatura(c, c.proximaCobrancaEm);
      if (!ABERTAS.includes(nova.status) || !faturaDoMercadoPago(nova) || centavos(ap.transaction_amount) < centavos(nova.valor)) {
        console.error('[mp-cartao] cobrança', ap.id, 'aprovada e a fatura do próximo ciclo não aceita a baixa, cliente', clienteId);
        return false;
      }
      alvo = nova;
    }
    // O indice unico garante: o mesmo pagamento nunca marca duas faturas.
    let marcou;
    try {
      marcou = await prisma.faturaAssinatura.updateMany({ where: { id: alvo.id, status: { in: ABERTAS } }, data: { cobrancaExternaId: marca, formaPagamento: 'CREDIT_CARD' } });
    } catch (e) {
      if (e?.code === 'P2002') return false;
      throw e;
    }
    if (marcou.count !== 1) return false;
  }

  await marcarFaturaPaga(alvo.id, pagaEm, { formaPagamento: 'CREDIT_CARD' });
  const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { periodoPagoAte: true } });
  const { avisar } = require('./avisos');
  const { textoPagamentoConfirmado } = require('./pagamentoFatura');
  await avisar(clienteId, { ...textoPagamentoConfirmado({ valor: alvo.valor, periodoPagoAte: cliente?.periodoPagoAte || null }), dados: { faturaId: alvo.id } })
    .catch((e) => console.error('[mp-cartao] aviso de pagamento', alvo.id, e?.message));
  return true;
}

/**
 * Le a assinatura e as cobrancas no Mercado Pago e acerta o lado de ca.
 * @param {{ extras?: Object[] }} [op] cobrancas ja lidas (vindas do aviso)
 * @returns {Promise<{ situacao: string|null, pagas: number }>}
 */
async function conferirCartao(clienteId, { extras = [] } = {}) {
  const c = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { plano: true, mensalidade: true, cicloAssinatura: true, mpAssinaturaId: true, mpAssinaturaStatus: true } });
  if (!mp.temChave() || !c) return { situacao: null, pagas: 0 };
  if (!c.mpAssinaturaId) {
    // Cadastro que ficou incerto: encerra o que tiver sobrado la.
    if (c.mpAssinaturaStatus === CONFERIR) {
      await encerrarSobras(clienteId);
      await prisma.cliente.updateMany({ where: { id: clienteId, mpAssinaturaStatus: CONFERIR, mpAssinaturaId: null }, data: { mpAssinaturaStatus: null } });
    }
    return { situacao: null, pagas: 0 };
  }
  // Cadastro em andamento agora: nao mexe.
  if (String(c.mpAssinaturaStatus || '').startsWith(CRIANDO) && Date.now() - Number(c.mpAssinaturaStatus.slice(CRIANDO.length)) < TRAVA_MS) {
    return { situacao: null, pagas: 0 };
  }
  const id = c.mpAssinaturaId;
  const { avisar } = require('./avisos');

  let atual;
  try {
    atual = await lerAssinatura(id);
  } catch (e) {
    // 404 = a chave e de outra conta (ou a assinatura sumiu): NAO esquece o id,
    // porque o cartao pode seguir sendo cobrado la. Fica pro suporte.
    if (e?.statusMp === 404) {
      console.error('[mp-cartao] assinatura', id, 'do cliente', clienteId, 'não foi encontrada nesta conta do Mercado Pago');
      return { situacao: situacaoDoCartao(c.mpAssinaturaStatus), pagas: 0 };
    }
    throw e;
  }
  const status = atual?.status || null;

  // Cobrancas primeiro: a ultima pode ter sido aprovada antes do cancelamento.
  const lidas = await cobrancasDaAssinatura(id).catch((e) => {
    console.error('[mp-cartao] buscar cobranças', id, e?.statusMp || e?.status, e?.message);
    return [];
  });
  const porId = new Map();
  for (const ap of [...lidas, ...extras]) if (ap?.id && String(ap.preapproval_id) === id) porId.set(String(ap.id), ap);
  const ordenadas = [...porId.values()].filter(cobrancaAprovada).sort((a, b) => new Date(a.debit_date || a.date_created || 0) - new Date(b.debit_date || b.date_created || 0));
  let pagas = 0;
  for (const ap of ordenadas) if (await aplicarCobranca(clienteId, ap)) pagas += 1;

  if (status === 'cancelled') {
    // So quem tirou o id avisa (tela, aviso e rotina podem chegar juntos).
    const tirou = await prisma.cliente.updateMany({ where: { id: clienteId, mpAssinaturaId: id }, data: { mpAssinaturaId: null, mpAssinaturaStatus: null, formaPagamento: 'PIX' } });
    if (tirou.count === 1 && c.mpAssinaturaStatus === 'authorized') {
      await avisar(clienteId, {
        titulo: 'Cobrança no cartão encerrada',
        mensagem: 'A cobrança automática no cartão foi encerrada no Mercado Pago. As próximas faturas podem ser pagas por Pix, ou cadastre o cartão de novo em Meu plano.',
      }).catch((e) => console.error('[mp-cartao] aviso de encerramento', e?.message));
    }
    return { situacao: null, pagas };
  }
  if (status === 'authorized') {
    // Valor la diferente do plano de ca (troca de plano ou ajuste que nao chegou): acerta.
    const { valorDaFatura } = require('./cobranca');
    const frequencia = c.cicloAssinatura === 'ANUAL' ? 12 : 1;
    const valor = valorDaFatura(c);
    if (Number(atual?.auto_recurring?.frequency) === frequencia && centavos(atual.auto_recurring.transaction_amount) !== centavos(valor)) {
      await mp.chamarApi(caminho(id), { metodo: 'PUT', corpo: { auto_recurring: { transaction_amount: centavos(valor) / 100, currency_id: 'BRL' } } })
        .catch((e) => console.error('[mp-cartao] acertar valor', id, e?.statusMp || e?.status, e?.message));
    }
    // Sobra de cadastro antigo com a mesma referencia: encerra.
    await encerrarSobras(clienteId, id).catch((e) => console.error('[mp-cartao] sobras', clienteId, e?.statusMp || e?.status, e?.message));
  }
  if (status && status !== c.mpAssinaturaStatus) {
    await prisma.cliente.updateMany({ where: { id: clienteId, mpAssinaturaId: id, mpAssinaturaStatus: c.mpAssinaturaStatus }, data: { mpAssinaturaStatus: status } });
  }
  return { situacao: situacaoDoCartao(status), pagas };
}

// O endereco do aviso e publico: teto de consultas por minuto e um intervalo
// minimo por id, pra aviso repetido (ou forjado) nao gastar a API.
let janela = { inicio: 0, feitas: 0 };
const vistos = new Map();
function podeConsultar(chave, agora = Date.now()) {
  if (agora - janela.inicio > 60 * 1000) {
    janela = { inicio: agora, feitas: 0 };
    for (const [k, t] of vistos) if (agora - t > 60 * 1000) vistos.delete(k);
  }
  if (agora - (vistos.get(chave) || 0) < 30 * 1000) return 'repetido';
  if (janela.feitas >= 60) return 'cheio';
  janela.feitas += 1;
  vistos.set(chave, agora);
  return 'ok';
}

/**
 * Aviso do Mercado Pago sobre assinatura ou cobranca recorrente. O corpo so
 * diz qual id conferir. Acima do teto, erra de proposito: o Mercado Pago
 * reenvia depois (responder "ok" faria o aviso se perder).
 * @param {{ tipo: string, id: string }} aviso
 */
async function processarAviso({ tipo, id }) {
  const alvo = String(id || '');
  if (!ID_MP.test(alvo) || !mp.temChave()) return { ok: true, ignorado: true };
  if (!['subscription_preapproval', 'subscription_authorized_payment'].includes(tipo)) return { ok: true, ignorado: true };
  let clienteId = null;
  let extras = [];
  if (tipo === 'subscription_preapproval') {
    // Id desconhecido nao gasta nada: so consulta o banco.
    const c = await prisma.cliente.findFirst({ where: { mpAssinaturaId: alvo }, select: { id: true } });
    if (!c) return { ok: true, ignorado: true };
    clienteId = c.id;
  }
  const vez = podeConsultar(`${tipo}:${alvo}`);
  if (vez === 'repetido') return { ok: true, ignorado: true };
  if (vez === 'cheio') throw new mp.ErroMercadoPagoPlanos('Muitos avisos agora. Reenvie depois.', 429);
  if (tipo === 'subscription_authorized_payment') {
    const ap = await mp.chamarApi(`/authorized_payments/${encodeURIComponent(alvo)}`).catch((e) => ([400, 404].includes(e?.statusMp) ? null : Promise.reject(e)));
    const assinaturaId = ap?.preapproval_id ? String(ap.preapproval_id) : '';
    if (!ID_MP.test(assinaturaId)) return { ok: true, ignorado: true };
    const c = await prisma.cliente.findFirst({ where: { mpAssinaturaId: assinaturaId }, select: { id: true } });
    if (!c) return { ok: true, ignorado: true };
    clienteId = c.id;
    extras = [ap];
  }
  const r = await conferirCartao(clienteId, { extras });
  return { ok: true, pagas: r.pagas };
}

/** Rotina diaria: o que nem a tela nem o aviso pegaram. */
async function conferirTodos() {
  if (!mp.temChave()) return 0;
  let pagas = 0;
  let depois = null;
  for (;;) {
    const lote = await prisma.cliente.findMany({
      where: { OR: [{ mpAssinaturaId: { not: null } }, { mpAssinaturaStatus: CONFERIR }], ...(depois ? { id: { gt: depois } } : {}) },
      select: { id: true }, orderBy: { id: 'asc' }, take: 200,
    });
    for (const c of lote) {
      try {
        pagas += (await conferirCartao(c.id)).pagas;
      } catch (e) {
        console.error('[mp-cartao] conferir', c.id, e?.statusMp || e?.status, e?.message);
      }
    }
    if (lote.length < 200) break;
    depois = lote[lote.length - 1].id;
  }
  return pagas;
}

module.exports = {
  PREFIXO_CARTAO, ativarCartao, manterCartao, cancelarCartao, acertarValor, conferirCartao, conferirTodos, processarAviso, aplicarCobranca,
  situacaoDoCartao, cobrancaAprovada, faturaParaOValor, faturaDoMercadoPago, corpoDaAssinatura, podeConsultar,
};
