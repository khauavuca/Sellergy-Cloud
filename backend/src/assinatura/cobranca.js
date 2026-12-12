// =====================================================================
// COBRANCA DA MENSALIDADE DO SELLERGY — faturas, ciclo e regua de cobranca.
// =====================================================================
// Dois modos, escolhidos sozinhos:
//
//   AUTOMATICO (ASAAS_PLATAFORMA_API_KEY preenchida): ao assinar, o cliente
//   vira uma assinatura recorrente no Asaas (Pix, boleto ou cartao). O Asaas
//   gera cada cobranca e avisa pelo webhook (ver ./webhookAsaas.js), que cria
//   e baixa as faturas aqui. O cartao e digitado na pagina do Asaas: o numero
//   nunca passa pelo nosso servidor.
//
//   MANUAL (sem chave): faturas geradas aqui todo mes e baixa feita pelo admin.
//
// Rotina diaria (worker.js, 06:00), nos dois modos:
//   1. (manual) gera a fatura de quem vence em ate 3 dias;
//   2. marca como VENCIDA a fatura ABERTA que passou do vencimento;
//   3. recalcula o status (ATIVA -> ATRASADA -> SUSPENSA em 10 dias;
//      AGUARDANDO_PAGAMENTO -> SUSPENSA 3 dias depois da 1a cobranca vencer);
//   4. regua: avisa no sistema e no WhatsApp 3 dias antes, no dia, e com
//      1, 3 e 7 dias de atraso; teste gratis acabando (3 e 1 dia) e acabado.
// =====================================================================

const prisma = require('../prisma');
const { obterPlano, DESCONTO_ANUAL, DIAS_DE_TRIAL } = require('../planos/catalogo');
const { proximoStatusPorFaturas, situacaoAssinatura, DIA_MS, DIAS_ATE_SUSPENDER, DIAS_TOLERANCIA_PRIMEIRA } = require('./situacao');
const asaas = require('./asaasPlataforma');
const mpPlanos = require('./mercadoPagoPlanos');
const { avisar } = require('./avisos');

const DIAS_ANTES_PARA_FATURAR = 3;
// Passos da regua: dias em relacao ao vencimento (negativo = antes).
const REGUA = [-3, 0, 1, 3, 7];

function competenciaDe(data) {
  const d = new Date(data);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function somarMeses(data, meses) {
  const d = new Date(data);
  const dia = d.getDate();
  d.setMonth(d.getMonth() + meses);
  // 31/01 + 1 mes nao pode virar 03/03: fica no ultimo dia do mes.
  if (d.getDate() !== dia) d.setDate(0);
  return d;
}

function somarUmMes(data) {
  return somarMeses(data, 1);
}

function brl(v) {
  return `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
}

function dataBr(d) {
  return new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

/** Valor de UMA cobranca: mensal, ou o ano inteiro com 20% de desconto. */
function valorDoCiclo(plano, ciclo = 'MENSAL', mensalidadeNegociada = 0) {
  const mensal = mensalidadeNegociada > 0 ? mensalidadeNegociada : obterPlano(plano).precoMensal;
  if (ciclo === 'ANUAL') return Math.round(mensal * 12 * (1 - DESCONTO_ANUAL) * 100) / 100;
  return mensal;
}

function valorDaFatura(cliente) {
  return valorDoCiclo(cliente.plano, cliente.cicloAssinatura, cliente.mensalidade);
}

function descricaoAssinatura(plano, ciclo, { bonusMeses = 0, cupomCodigo = null } = {}) {
  const base = `Sellergy Cloud - plano ${obterPlano(plano).nome} (${ciclo === 'ANUAL' ? 'anual' : 'mensal'})`;
  if (!bonusMeses) return base;
  return `${base} + ${bonusMeses} ${bonusMeses === 1 ? 'mês grátis' : 'meses grátis'}${cupomCodigo ? ` (cupom ${cupomCodigo})` : ''}`;
}

/**
 * Cupom de meses gratis pendente depois de assinar. PURA.
 * - cupom novo de meses gratis (so chega aqui no anual) -> ele;
 * - anual sem cupom novo -> mantem o que ja estava;
 * - mensal -> nenhum (o cupom anterior, se havia, e devolvido).
 * @returns {{ cupomPendente: string|null, bonusPendenteMeses: number, descartado: string|null }}
 */
function bonusAoAssinar({ ciclo, bonusMeses = 0, cupomCodigo = null, atual = {} }) {
  const anterior = atual.cupomPendente || null;
  if (bonusMeses > 0 && ciclo === 'ANUAL') {
    return { cupomPendente: cupomCodigo, bonusPendenteMeses: bonusMeses, descartado: anterior && anterior !== cupomCodigo ? anterior : null };
  }
  if (ciclo === 'ANUAL') return { cupomPendente: anterior, bonusPendenteMeses: anterior ? Number(atual.bonusPendenteMeses || 0) : 0, descartado: null };
  return { cupomPendente: null, bonusPendenteMeses: 0, descartado: anterior };
}

/** Cria (idempotente por competencia) a fatura local. So no modo manual. */
async function gerarFatura(cliente, referencia) {
  const competencia = competenciaDe(referencia);
  const existente = await prisma.faturaAssinatura.findUnique({
    where: { clienteId_competencia: { clienteId: cliente.id, competencia } },
  });
  const fatura = existente || await prisma.faturaAssinatura.create({
    data: { clienteId: cliente.id, competencia, valor: valorDaFatura(cliente), vencimento: new Date(referencia) },
  });
  // Trocou de plano ou de ciclo antes de pagar: a fatura em aberto acompanha o
  // valor novo. So enquanto nenhuma cobranca saiu pra ela (um Pix ja gerado no
  // valor antigo continua quitando a fatura como ela estava).
  if (existente && existente.status === 'ABERTA' && !existente.cobrancaExternaId && Math.round(existente.valor * 100) !== Math.round(valorDaFatura(cliente) * 100)) {
    const mudou = await prisma.faturaAssinatura.updateMany({ where: { id: existente.id, status: 'ABERTA' }, data: { valor: valorDaFatura(cliente) } });
    if (mudou.count === 1) fatura.valor = valorDaFatura(cliente);
  }
  const meses = cliente.cicloAssinatura === 'ANUAL' ? 12 : 1;
  await prisma.cliente.update({ where: { id: cliente.id }, data: { proximaCobrancaEm: somarMeses(referencia, meses) } });

  if (!existente) {
    await avisar(cliente.id, {
      titulo: 'Fatura do Sellergy disponível',
      mensagem: `Sua mensalidade de ${competencia} (${brl(fatura.valor)}) vence em ${dataBr(fatura.vencimento)}.`,
      whatsapp: false, // a regua manda o WhatsApp 3 dias antes
      emailExtra: emailDaFatura(fatura, 'Aberta'),
      dados: { faturaId: fatura.id },
    });
  }
  return fatura;
}

/** Recalcula o status de um cliente pelas faturas vencidas. */
async function recalcularStatus(clienteId, agora = new Date()) {
  const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true, statusAssinatura: true } });
  if (!cliente) return null;
  const vencida = await prisma.faturaAssinatura.findFirst({
    where: { clienteId, status: 'VENCIDA' }, orderBy: { vencimento: 'asc' }, select: { vencimento: true },
  });
  const novo = proximoStatusPorFaturas({ statusAtual: cliente.statusAssinatura, faturaVencidaMaisAntiga: vencida?.vencimento || null, agora });
  if (novo !== cliente.statusAssinatura) {
    await prisma.cliente.update({ where: { id: clienteId }, data: { statusAssinatura: novo } });
    if (novo === 'SUSPENSA') {
      const primeira = cliente.statusAssinatura === 'AGUARDANDO_PAGAMENTO';
      await avisar(clienteId, {
        titulo: 'Conta em modo somente leitura',
        mensagem: primeira
          ? `O primeiro pagamento do plano venceu há ${DIAS_TOLERANCIA_PRIMEIRA} dias e não foi confirmado. Você ainda consulta tudo, mas não registra vendas nem agendamentos até pagar. Nenhum dado foi apagado.`
          : `A mensalidade está em atraso há mais de ${DIAS_ATE_SUSPENDER} dias. Você ainda consulta tudo, mas não registra vendas nem agendamentos até regularizar. Nenhum dado foi apagado.`,
      });
    }
    if (novo === 'ATIVA' && ['ATRASADA', 'SUSPENSA'].includes(cliente.statusAssinatura)) {
      await avisar(clienteId, { titulo: 'Pagamento recebido', mensagem: 'Tudo certo com a sua assinatura. Obrigado!' });
    }
  }
  return novo;
}

/** Baixa (manual pelo admin ou pelo webhook do Asaas). Idempotente. */
async function marcarFaturaPaga(faturaId, agora = new Date(), { formaPagamento } = {}) {
  const atual = await prisma.faturaAssinatura.findUnique({ where: { id: faturaId } });
  if (!atual) throw Object.assign(new Error('Fatura nao encontrada.'), { code: 'P2025' });
  if (atual.status === 'PAGA') return atual;
  // So uma baixa vence (clique duplo do admin, ou admin + webhook juntos).
  const virou = await prisma.faturaAssinatura.updateMany({
    where: { id: faturaId, status: { not: 'PAGA' } },
    data: { status: 'PAGA', pagaEm: agora, ...(formaPagamento ? { formaPagamento } : {}) },
  });
  const fatura = await prisma.faturaAssinatura.findUnique({ where: { id: faturaId } });
  if (virou.count === 0) return fatura;
  await registrarPeriodoPago(faturaId);
  // Primeiro pagamento confirmado (contratou no teste ou depois dele): vira ATIVA.
  await prisma.cliente.updateMany({ where: { id: fatura.clienteId, statusAssinatura: { in: ['TRIAL', 'AGUARDANDO_PAGAMENTO'] } }, data: { statusAssinatura: 'ATIVA' } });
  await recalcularStatus(fatura.clienteId, agora);
  return fatura;
}

/**
 * Periodo que uma fatura paga cobre: do vencimento ate +1 mes (mensal) ou
 * +12 meses (anual). PURA. O vencimento e o D0 da 1a cobranca (fim do teste
 * ou dia da contratacao) e, nas renovacoes, o dia do ciclo no Asaas; pagar
 * antes ou depois nao muda o periodo.
 */
function periodoDaFatura(vencimento, ciclo = 'MENSAL', bonusMeses = 0) {
  const inicio = new Date(vencimento);
  return { inicio, fim: somarMeses(inicio, (ciclo === 'ANUAL' ? 12 : 1) + Math.max(0, Number(bonusMeses) || 0)) };
}

/** Recalcula Cliente.periodoPagoAte (maior fim entre as faturas pagas). */
async function atualizarPeriodoPagoAte(clienteId) {
  const r = await prisma.faturaAssinatura.aggregate({ where: { clienteId, status: 'PAGA' }, _max: { periodoFim: true } });
  const periodoPagoAte = r._max.periodoFim || null;
  await prisma.cliente.update({ where: { id: clienteId }, data: { periodoPagoAte } });
  return periodoPagoAte;
}

/**
 * Ciclo que a fatura paga de fato cobre. PURA. Conta anual so vale como ano
 * (e ganha bonus de cupom) se o valor for de ano: uma mensalidade que ficou
 * em aberto antes de trocar pro anual cobre 1 mes. Corte em metade do valor
 * anual do plano atual (anual ~ 9,6 mensalidades).
 */
function cicloDaFatura(valor, cliente) {
  if (cliente?.cicloAssinatura !== 'ANUAL') return 'MENSAL';
  const anual = valorDoCiclo(cliente.plano, 'ANUAL', cliente.mensalidade);
  return Number(valor) >= anual / 2 ? 'ANUAL' : 'MENSAL';
}

/**
 * Grava o periodo da fatura que acabou de ser paga. Idempotente.
 * Cupom de meses gratis pendente (so anual) entra aqui: a fatura passa a
 * cobrir 12 + N meses e a proxima cobranca do Asaas anda N meses.
 */
async function registrarPeriodoPago(faturaId) {
  const f = await prisma.faturaAssinatura.findUnique({
    where: { id: faturaId },
    select: {
      id: true, clienteId: true, status: true, vencimento: true, periodoInicio: true, valor: true,
      cliente: { select: { cicloAssinatura: true, plano: true, mensalidade: true, cupomPendente: true, bonusPendenteMeses: true } },
    },
  });
  if (!f || f.status !== 'PAGA') return null;
  let bonusMeses = 0;
  // Tela e webhook podem chegar juntos: so quem marca o inicio do periodo
  // (updateMany com periodoInicio null) calcula o fim e pega o bonus.
  const marcou = f.periodoInicio ? { count: 0 } : await prisma.faturaAssinatura.updateMany({
    where: { id: f.id, periodoInicio: null }, data: { periodoInicio: new Date(f.vencimento) },
  });
  if (marcou.count === 1) {
    const ciclo = cicloDaFatura(f.valor, f.cliente);
    // Pega o bonus do cliente (updateMany): nunca soma 2 vezes.
    if (ciclo === 'ANUAL' && f.cliente?.bonusPendenteMeses > 0) {
      const pegou = await prisma.cliente.updateMany({
        where: { id: f.clienteId, bonusPendenteMeses: f.cliente.bonusPendenteMeses },
        data: { cupomPendente: null, bonusPendenteMeses: 0 },
      });
      if (pegou.count === 1) bonusMeses = f.cliente.bonusPendenteMeses;
    }
    const { inicio, fim } = periodoDaFatura(f.vencimento, ciclo, bonusMeses);
    await prisma.faturaAssinatura.update({
      where: { id: f.id },
      data: { periodoInicio: inicio, periodoFim: fim, ...(bonusMeses ? { bonusMeses, cupomCodigo: f.cliente.cupomPendente } : {}) },
    });
  }
  const periodoPagoAte = await atualizarPeriodoPagoAte(f.clienteId);
  if (bonusMeses) {
    await aplicarBonusNoAsaas(f.id).catch((e) => console.error('[assinatura/bonus] asaas', f.id, e?.status, e?.message));
  }
  return periodoPagoAte;
}

/**
 * Empurra a proxima cobranca pro fim do periodo com o bonus (renovacao em
 * D0 + 12 + N meses). Muda a data da assinatura e, se o Asaas ja gerou a
 * cobranca seguinte, a data dela. Sem assinatura no Asaas (modo manual),
 * muda proximaCobrancaEm. Marca bonusAplicadoEm; a rotina diaria repete se
 * falhar.
 */
async function aplicarBonusNoAsaas(faturaId, agora = new Date()) {
  const f = await prisma.faturaAssinatura.findUnique({
    where: { id: faturaId },
    select: { id: true, clienteId: true, periodoFim: true, bonusMeses: true, bonusAplicadoEm: true, cobrancaExternaId: true, cliente: { select: { asaasAssinaturaId: true } } },
  });
  if (!f || !f.bonusMeses || f.bonusAplicadoEm || !f.periodoFim) return false;
  const assinaturaId = f.cliente?.asaasAssinaturaId;
  if (assinaturaId && asaas.ativo()) {
    await asaas.atualizarProximoVencimento(assinaturaId, f.periodoFim);
    const alvo = asaas.dataIso(f.periodoFim);
    const cobrancas = await asaas.cobrancasDaAssinatura(assinaturaId);
    for (const c of cobrancas) {
      if (c.id === f.cobrancaExternaId || !['PENDING', 'OVERDUE'].includes(c.status) || String(c.dueDate) >= alvo) continue;
      await asaas.atualizarVencimentoCobranca(c.id, f.periodoFim);
    }
  } else {
    await prisma.cliente.update({ where: { id: f.clienteId }, data: { proximaCobrancaEm: f.periodoFim } });
  }
  await prisma.faturaAssinatura.update({ where: { id: f.id }, data: { bonusAplicadoEm: agora } });
  return true;
}

/** Rotina: repete o bonus que nao chegou ao Asaas. */
async function aplicarBonusPendentes(agora = new Date()) {
  const pendentes = await prisma.faturaAssinatura.findMany({
    where: { status: 'PAGA', bonusMeses: { gt: 0 }, bonusAplicadoEm: null }, select: { id: true }, take: 50,
  });
  let aplicados = 0;
  for (const p of pendentes) {
    const ok = await aplicarBonusNoAsaas(p.id, agora).catch((e) => {
      console.error('[assinatura/bonus] pendente', p.id, e?.status, e?.message);
      return false;
    });
    if (ok) aplicados += 1;
  }
  return aplicados;
}

/**
 * O cliente escolheu um plano (no teste, depois dele ou trocando).
 * @param {string} clienteId
 * @param {string} plano BASIC | PRO | PREMIUM
 * @param {{ ciclo?: 'MENSAL'|'ANUAL', formaPagamento?: string, cpfCnpj?: string, agora?: Date }} [op]
 * @returns {Promise<{ cliente: object, fatura: object|null, linkPagamento: string|null, modo: 'AUTOMATICO'|'MANUAL' }>}
 */
async function assinarPlano(clienteId, plano, { ciclo = 'MENSAL', formaPagamento = 'UNDEFINED', cpfCnpj, mensalidade, cupomDesconto, bonusMeses = 0, cupomCodigo = null, agora = new Date() } = {}) {
  const atual = await prisma.cliente.findUnique({
    where: { id: clienteId },
    select: {
      id: true, nome: true, email: true, telefone: true, cpfCnpj: true, plano: true, mensalidade: true,
      statusAssinatura: true, trialAte: true, asaasCustomerId: true, asaasAssinaturaId: true, cicloAssinatura: true,
      cupomPendente: true, bonusPendenteMeses: true, periodoPagoAte: true,
    },
  });
  if (!atual) throw Object.assign(new Error('Cliente nao encontrado.'), { code: 'P2025' });
  // Meses gratis nao adiam a cobranca: viram acesso no fim do ano pago, depois
  // que o 1o pagamento cair (registrarPeriodoPago).
  const bonus = bonusAoAssinar({ ciclo, bonusMeses, cupomCodigo, atual });
  const descricao = descricaoAssinatura(plano, ciclo, { bonusMeses: bonus.bonusPendenteMeses, cupomCodigo: bonus.cupomPendente });

  // D0 (comeco do periodo pago) = fim do teste, ou hoje se o teste ja acabou.
  // Assinou no teste: a primeira cobranca so vence quando o teste acaba (os
  // dias gratis que sobram continuam valendo). Fora do teste: vence hoje.
  const fimTeste = atual.statusAssinatura === 'TRIAL' && atual.trialAte && new Date(atual.trialAte) > agora ? new Date(atual.trialAte) : null;
  // Ainda tem periodo pago (ex.: desfez o cancelamento agendado): a proxima
  // cobranca so vence quando ele acabar.
  // Conta CANCELADA paga de novo na hora (o periodo de quem foi estornado
  // nao conta).
  const pagoAte = atual.statusAssinatura !== 'CANCELADA' && atual.periodoPagoAte && new Date(atual.periodoPagoAte) > agora ? new Date(atual.periodoPagoAte) : null;
  const vencimento = fimTeste || pagoAte || new Date(agora);
  // Mensalidade negociada (cupom de %): passa a valer ja nesta assinatura.
  if (mensalidade !== undefined) {
    await prisma.cliente.update({ where: { id: clienteId }, data: { mensalidade, ...(cupomDesconto !== undefined ? { cupomDescontoCodigo: cupomDesconto } : {}) } });
    atual.mensalidade = mensalidade;
  }
  const valor = valorDoCiclo(plano, ciclo, atual.mensalidade);
  const documento = cpfCnpj || atual.cpfCnpj;
  // Assinar nunca e pagar: quem vem do teste ou de um cancelamento espera o
  // primeiro pagamento confirmado pra virar ATIVA. Quem ja assina (troca de
  // plano) fica no status em que esta.
  const statusAssinatura = statusAoAssinar(atual.statusAssinatura);

  // Planos por Pix do Mercado Pago ligado no CRM: fatura local (modo manual),
  // paga com o Pix gerado em mercadoPagoPlanos.js. O Asaas fica de lado.
  const porMercadoPago = mpPlanos.ligado();
  // Cartao todo mes pelo Mercado Pago: so com a chave publica salva no CRM.
  const noCartao = porMercadoPago && formaPagamento === 'CREDIT_CARD' && Boolean(mpPlanos.chavePublica());
  // Qualquer outro caminho (Pix, Asaas, manual): a cobranca no cartao do
  // Mercado Pago e encerrada antes, pra nunca cobrar em dois lugares. Se o
  // Mercado Pago nao confirmar, a troca nao acontece.
  if (!noCartao) await require('./mercadoPagoCartao').cancelarCartao(clienteId);
  if (asaas.ativo() && !porMercadoPago) {
    if (!documento) throw Object.assign(new Error('Informe o CPF ou CNPJ para emitir a cobrança.'), { status: 422, campos: ['cpfCnpj'] });
    let customerId = atual.asaasCustomerId;
    if (!customerId) {
      customerId = await asaas.criarCustomer({ nome: atual.nome, cpfCnpj: documento, email: atual.email, telefone: atual.telefone, referencia: atual.id });
    } else if (cpfCnpj && cpfCnpj !== atual.cpfCnpj) {
      await asaas.atualizarCustomer(customerId, { nome: atual.nome, cpfCnpj: documento, email: atual.email, telefone: atual.telefone });
    }

    let assinaturaId = atual.asaasAssinaturaId;
    if (assinaturaId) {
      await asaas.atualizarAssinatura(assinaturaId, { valor, ciclo, forma: formaPagamento, descricao });
    } else {
      assinaturaId = await asaas.criarAssinatura({
        customerId, valor, ciclo, forma: formaPagamento, primeiroVencimento: vencimento,
        descricao, referencia: atual.id,
      });
    }

    const cliente = await prisma.cliente.update({
      where: { id: clienteId },
      data: {
        plano, cicloAssinatura: ciclo, formaPagamento, cpfCnpj: documento,
        asaasCustomerId: customerId, asaasAssinaturaId: assinaturaId,
        statusAssinatura,
        proximaCobrancaEm: null, canceladoEm: null, motivoCancelamento: null, cancelamentoAgendadoPara: null,
        cupomPendente: bonus.cupomPendente, bonusPendenteMeses: bonus.bonusPendenteMeses,
      },
      select: { id: true, plano: true, cicloAssinatura: true, statusAssinatura: true },
    });

    // Link da cobranca em aberto mais proxima (pagina do Asaas: Pix, boleto ou cartao).
    const cobrancas = await asaas.cobrancasDaAssinatura(assinaturaId).catch(() => []);
    const aberta = cobrancas.find((c) => ['PENDING', 'OVERDUE'].includes(c.status));
    const local = aberta ? await sincronizarCobranca(clienteId, aberta) : null;
    // faturaId: a tela abre o pagamento (Pix ou boleto) dentro do sistema.
    return {
      cliente, fatura: null, faturaId: local && !local.ignorada ? local.id : null, linkPagamento: aberta?.invoiceUrl || null, modo: 'AUTOMATICO',
      primeiraCobranca: aberta ? { valor: Number(aberta.value), vencimento: new Date(`${aberta.dueDate}T12:00:00-03:00`) } : { valor, vencimento },
      cupomDescartado: bonus.descartado,
    };
  }

  // Modo manual. Pelo Mercado Pago: Pix a cada fatura, ou cartao todo mes.
  const cliente = await prisma.cliente.update({
    where: { id: clienteId },
    data: {
      plano, cicloAssinatura: ciclo, formaPagamento: porMercadoPago ? (noCartao ? 'CREDIT_CARD' : 'PIX') : formaPagamento, cpfCnpj: documento || undefined,
      statusAssinatura, proximaCobrancaEm: vencimento, canceladoEm: null, motivoCancelamento: null, cancelamentoAgendadoPara: null,
      cupomPendente: bonus.cupomPendente, bonusPendenteMeses: bonus.bonusPendenteMeses,
    },
    select: { id: true, plano: true, mensalidade: true, cicloAssinatura: true, statusAssinatura: true },
  });
  const fatura = await gerarFatura(cliente, vencimento);
  // Cartao: quem ja tem cartao cadastrado segue nele (so acerta o valor). Quem
  // nao tem cadastra em seguida, na propria tela (cartaoPendente), com os
  // campos do Mercado Pago. Ate la a fatura pode ser paga por Pix.
  let cartaoPendente = false;
  if (noCartao) {
    // Falhou agora? A rotina diaria acerta o valor la (conferirCartao).
    const r = await require('./mercadoPagoCartao').manterCartao(clienteId).catch((e) => {
      console.error('[assinatura/cartao]', e?.statusMp || e?.status, e?.message, e?.detalhe || '');
      return { situacao: 'ATIVO' };
    });
    cartaoPendente = r.situacao !== 'ATIVO';
  }
  return { cliente, fatura, faturaId: porMercadoPago ? fatura.id : null, linkPagamento: null, cartaoPendente, modo: 'MANUAL', primeiraCobranca: { valor: fatura.valor, vencimento: fatura.vencimento }, cupomDescartado: bonus.descartado };
}

/** Status depois de assinar. PURA. */
function statusAoAssinar(statusAtual) {
  return ['TRIAL', 'CANCELADA'].includes(statusAtual) ? 'AGUARDANDO_PAGAMENTO' : statusAtual;
}

/** Cancela a assinatura. A conta fica so pra consulta; nada e apagado. */
/** Prazo do direito de arrependimento (CDC art. 49): estorno integral. */
const DIAS_ARREPENDIMENTO = 7;

/**
 * Fatura que da direito ao estorno integral: a unica paga, pelo Asaas, ha no
 * maximo 7 dias. PURA. `pagas` = faturas PAGA da conta (ate 2 bastam).
 */
function faturaDeArrependimento(pagas, agora = new Date()) {
  if (!Array.isArray(pagas) || pagas.length !== 1) return null;
  const f = pagas[0];
  if (!f?.cobrancaExternaId || !f.pagaEm) return null;
  const passou = agora.getTime() - new Date(f.pagaEm).getTime();
  return passou >= 0 && passou <= DIAS_ARREPENDIMENTO * DIA_MS ? f : null;
}

/**
 * Cancela a assinatura. Para de cobrar na hora; o acesso:
 * - antes do 1o pagamento, com teste sobrando: volta ao teste;
 * - ate 7 dias do 1o pagamento: estorno integral e encerra na hora;
 * - com periodo pago sobrando: segue ate o fim dele (cancelamentoAgendadoPara)
 *   e a rotina diaria encerra;
 * - sem periodo pago, ou `imediato` (CRM): encerra na hora.
 * @returns cliente + { cancelamentoAgendadoPara, estorno: null|{ ok, valor, erro? } }
 */
async function cancelarAssinatura(clienteId, { motivo = null, agora = new Date(), imediato = false, semEstorno = false } = {}) {
  const c = await prisma.cliente.findUnique({
    where: { id: clienteId },
    select: { asaasAssinaturaId: true, statusAssinatura: true, trialAte: true, cupomPendente: true, periodoPagoAte: true, arrependimentoUsadoEm: true },
  });
  if (!c) throw Object.assign(new Error('Cliente nao encontrado.'), { code: 'P2025' });
  // Cupom de meses gratis que ainda nao virou acesso: volta pra conta poder usar.
  if (c.cupomPendente) {
    await require('../admin/planos').liberarCupom(c.cupomPendente, clienteId).catch((e) => console.error('[assinatura/cancelar] cupom', e?.message));
    await prisma.cliente.update({ where: { id: clienteId }, data: { cupomPendente: null, bonusPendenteMeses: 0 } });
  }
  if (c.asaasAssinaturaId && asaas.ativo()) {
    await asaas.cancelarAssinatura(c.asaasAssinaturaId).catch((e) => {
      if (e.status !== 404) throw e;
    });
  }
  // Cartao recorrente do Mercado Pago: para de cobrar tambem.
  await require('./mercadoPagoCartao').cancelarCartao(clienteId);
  await prisma.faturaAssinatura.updateMany({ where: { clienteId, status: 'ABERTA' }, data: { status: 'CANCELADA' } });
  // Desistiu antes do primeiro pagamento com dias de teste sobrando: volta ao
  // teste, com a mesma data de fim (nao perde nem ganha dias).
  if (voltaAoTeste(c, agora)) {
    const cliente = await prisma.cliente.update({
      where: { id: clienteId },
      data: { statusAssinatura: 'TRIAL', asaasAssinaturaId: null, proximaCobrancaEm: null, motivoCancelamento: motivo ? String(motivo).slice(0, 300) : null },
      select: { id: true, statusAssinatura: true, canceladoEm: true, trialAte: true },
    });
    await avisar(clienteId, {
      titulo: 'Assinatura cancelada',
      mensagem: `Nada foi cobrado. Seu teste grátis continua até ${dataBr(c.trialAte)}.`,
      emailExtra: { blocos: [{ linhas: [['Valor cobrado', 'R$ 0,00'], ['Teste grátis até', dataBr(c.trialAte)]] }] },
      whatsapp: false,
    });
    return cliente;
  }
  const motivoCurto = motivo ? String(motivo).slice(0, 300) : null;

  // Arrependimento: estorno integral pelo Asaas, uma vez por conta. Se o
  // Asaas recusar (boleto, por exemplo), fica anotado na fatura pro suporte
  // fazer e a conta encerra do mesmo jeito (quem pediu o dinheiro de volta
  // nao segue usando).
  let estorno = null;
  if (!imediato && !semEstorno && !c.arrependimentoUsadoEm) {
    const pagas = await prisma.faturaAssinatura.findMany({
      where: { clienteId, status: 'PAGA' }, orderBy: { pagaEm: 'asc' }, take: 2,
      select: { id: true, valor: true, pagaEm: true, cobrancaExternaId: true },
    });
    const f = faturaDeArrependimento(pagas, agora);
    // Marca antes de chamar o Asaas: dois pedidos juntos nao estornam 2 vezes.
    const marcou = f ? await prisma.cliente.updateMany({ where: { id: clienteId, arrependimentoUsadoEm: null }, data: { arrependimentoUsadoEm: agora } }) : { count: 0 };
    if (f && marcou.count === 1) {
      try {
        await asaas.estornarCobranca(f.cobrancaExternaId, { descricao: 'Cancelamento em até 7 dias (direito de arrependimento)' });
        estorno = { ok: true, valor: f.valor };
        // Ja tira o periodo pago (o webhook do estorno chega depois).
        await prisma.faturaAssinatura.update({ where: { id: f.id }, data: { status: 'CANCELADA', pagaEm: null } });
        await atualizarPeriodoPagoAte(clienteId);
        // Dinheiro devolvido: a nota da fatura tambem cai.
        await require('./notaFiscal').cancelarNotaDaFatura(f.id).catch((e) => console.error('[assinatura/nota] estorno', f.id, e?.message));
      } catch (e) {
        estorno = { ok: false, valor: f.valor, erro: e?.message || 'Asaas recusou o estorno.' };
        await prisma.faturaAssinatura.update({ where: { id: f.id }, data: { estornoErro: String(estorno.erro).slice(0, 300) } });
      }
    }
  }

  const pagoAte = c.periodoPagoAte && new Date(c.periodoPagoAte) > agora ? new Date(c.periodoPagoAte) : null;
  if (!imediato && pagoAte && !estorno) {
    const cliente = await prisma.cliente.update({
      where: { id: clienteId },
      data: { asaasAssinaturaId: null, proximaCobrancaEm: null, canceladoEm: agora, motivoCancelamento: motivoCurto, cancelamentoAgendadoPara: pagoAte },
      select: { id: true, statusAssinatura: true, canceladoEm: true, cancelamentoAgendadoPara: true },
    });
    await recalcularStatus(clienteId, agora);
    await avisar(clienteId, {
      titulo: 'Cancelamento agendado',
      mensagem: `Nada mais será cobrado. Você continua usando o plano até ${dataBr(pagoAte)}; depois a conta fica só para consulta e exportação por 60 dias. Mudou de ideia? Em Meu plano, clique em Manter assinatura.`,
      emailExtra: { blocos: [{ linhas: [['Próximas cobranças', 'Canceladas'], ['Usa o plano até', dataBr(pagoAte)], ['Depois disso', 'Só consulta e exportação por 60 dias']] }], botao: { texto: 'Manter assinatura', link: `${require('../utils/emailModelo').baseUrlApp()}/app/plano` } },
    });
    return { ...cliente, estorno };
  }

  const cliente = await prisma.cliente.update({
    where: { id: clienteId },
    data: { statusAssinatura: 'CANCELADA', asaasAssinaturaId: null, proximaCobrancaEm: null, canceladoEm: agora, motivoCancelamento: motivoCurto, cancelamentoAgendadoPara: null },
    select: { id: true, statusAssinatura: true, canceladoEm: true, cancelamentoAgendadoPara: true },
  });
  await avisar(clienteId, estorno?.ok
    ? {
      titulo: 'Assinatura cancelada e pagamento devolvido',
      mensagem: `Estornamos ${brlTexto(estorno.valor)}. O dinheiro volta pelo mesmo meio de pagamento (no cartão, pode aparecer só na fatura seguinte). A conta fica disponível só para consulta e exportação por 60 dias.`,
      emailExtra: { blocos: [{ linhas: [['Valor devolvido', brlTexto(estorno.valor)], ['Acesso à conta', 'Só consulta por 60 dias']] }] },
    }
    : estorno ? {
      titulo: 'Assinatura cancelada',
      mensagem: `Não conseguimos devolver o pagamento de ${brlTexto(estorno.valor)} automaticamente. Nossa equipe vai fazer o estorno e avisar você. A conta fica disponível só para consulta e exportação por 60 dias.`,
    }
    : {
      titulo: 'Assinatura cancelada',
      mensagem: 'Sua conta fica disponível só para consulta e exportação por 60 dias. Para voltar, é só escolher um plano.',
    });
  return { ...cliente, estorno };
}

function brlTexto(v) {
  return `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Desfaz o cancelamento agendado: volta a cobrar no fim do periodo pago. */
async function manterAssinatura(clienteId, { agora = new Date() } = {}) {
  const c = await prisma.cliente.findUnique({
    where: { id: clienteId },
    select: { plano: true, cicloAssinatura: true, formaPagamento: true, cancelamentoAgendadoPara: true },
  });
  if (!c) throw Object.assign(new Error('Cliente nao encontrado.'), { code: 'P2025' });
  if (!c.cancelamentoAgendadoPara || new Date(c.cancelamentoAgendadoPara) <= agora) {
    throw Object.assign(new Error('Não há cancelamento agendado.'), { code: 'SEM_CANCELAMENTO' });
  }
  const r = await assinarPlano(clienteId, c.plano, { ciclo: c.cicloAssinatura || 'MENSAL', formaPagamento: c.formaPagamento || 'UNDEFINED', agora });
  await avisar(clienteId, { titulo: 'Assinatura mantida', mensagem: 'Cancelamento desfeito. A próxima cobrança vence quando o período pago acabar.', whatsapp: false });
  return r;
}

/**
 * Rotina: confere com o Asaas o que o aviso (webhook) pode nao ter contado.
 * - assinatura apagada no Asaas: cancela aqui (sem estorno; volta ao teste
 *   ou segue ate o fim do periodo pago, como um cancelamento normal);
 * - fatura em aberto: busca a cobranca e aplica (paga, vencida, apagada).
 * @returns {Promise<{ assinaturas: number, faturas: number }>} o que mudou
 */
async function conferirComAsaas(agora = new Date()) {
  const r = { assinaturas: 0, faturas: 0 };
  if (!asaas.ativo()) return r;
  const contas = await prisma.cliente.findMany({
    where: { asaasAssinaturaId: { not: null }, statusAssinatura: { in: ['AGUARDANDO_PAGAMENTO', 'ATIVA', 'ATRASADA', 'SUSPENSA'] } },
    select: { id: true, asaasAssinaturaId: true }, take: 300,
  });
  for (const c of contas) {
    const sub = await asaas.obterAssinatura(c.asaasAssinaturaId).catch((e) => (e?.status === 404 ? { deleted: true } : null));
    if (!sub?.deleted) continue;
    await cancelarAssinatura(c.id, { motivo: 'Assinatura apagada no Asaas', agora, semEstorno: true })
      .then(() => { r.assinaturas += 1; })
      .catch((e) => console.error('[assinatura/conferir] cancelar', c.id, e?.message));
  }
  const abertas = await prisma.faturaAssinatura.findMany({
    // As do Pix do Mercado Pago (prefixo "mp:") nao existem no Asaas: ficam de fora.
    where: { status: { in: ['ABERTA', 'VENCIDA'] }, cobrancaExternaId: { not: null }, NOT: { cobrancaExternaId: { startsWith: mpPlanos.PREFIXO } } },
    select: { id: true, clienteId: true, status: true, valor: true, vencimento: true, cobrancaExternaId: true }, take: 200,
  });
  const { aplicarCobranca } = require('./pagamentoFatura');
  for (const f of abertas) {
    try {
      let pg = await asaas.obterCobranca(f.cobrancaExternaId).catch((e) => {
        if (e?.status === 404) return null;
        throw e;
      });
      // Sumiu do Asaas: trata como apagada.
      if (!pg) pg = { id: f.cobrancaExternaId, value: f.valor, dueDate: asaas.dataIso(f.vencimento), status: 'DELETED', deleted: true };
      const nova = await aplicarCobranca(f.clienteId, pg);
      if (!nova.ignorada && nova.status !== f.status) r.faturas += 1;
    } catch (e) {
      console.error('[assinatura/conferir] fatura', f.id, e?.status, e?.message);
    }
  }
  return r;
}

/** Rotina: quem pediu pra cancelar e o periodo pago acabou vira CANCELADA. */
async function encerrarCancelamentosAgendados(agora = new Date()) {
  const lista = await prisma.cliente.findMany({
    where: { cancelamentoAgendadoPara: { lte: agora }, statusAssinatura: { not: 'CANCELADA' } },
    select: { id: true }, take: 200,
  });
  for (const c of lista) {
    await prisma.cliente.update({ where: { id: c.id }, data: { statusAssinatura: 'CANCELADA', cancelamentoAgendadoPara: null } });
    await avisar(c.id, {
      titulo: 'Assinatura encerrada',
      mensagem: 'O período pago terminou. A conta fica disponível só para consulta e exportação por 60 dias. Para voltar, é só escolher um plano.',
    });
  }
  return lista.length;
}

// ---------- cupom com prazo ----------
// Desconto de cupom por N meses fica registrado em ConfigPlataforma
// ('descontosTemporarios': [{ clienteId, ate }]). Vencido, a mensalidade
// volta ao preco do plano (inclusive na assinatura do Asaas).
const CHAVE_DESCONTOS = 'descontosTemporarios';

async function registrarDescontoTemporario(clienteId, ate) {
  const linha = await prisma.configPlataforma.findUnique({ where: { chave: CHAVE_DESCONTOS } });
  const lista = (Array.isArray(linha?.valor) ? linha.valor : []).filter((d) => d.clienteId !== clienteId);
  lista.push({ clienteId, ate: new Date(ate).toISOString() });
  await prisma.configPlataforma.upsert({ where: { chave: CHAVE_DESCONTOS }, create: { chave: CHAVE_DESCONTOS, valor: lista }, update: { valor: lista } });
}

async function reverterDescontosVencidos(agora = new Date()) {
  const linha = await prisma.configPlataforma.findUnique({ where: { chave: CHAVE_DESCONTOS } });
  const lista = Array.isArray(linha?.valor) ? linha.valor : [];
  const vencidos = lista.filter((d) => new Date(d.ate) <= agora);
  if (!vencidos.length) return 0;
  for (const d of vencidos) {
    const c = await prisma.cliente.update({
      where: { id: d.clienteId }, data: { mensalidade: 0, cupomDescontoCodigo: null },
      select: { plano: true, cicloAssinatura: true, asaasAssinaturaId: true },
    }).catch(() => null);
    if (c?.asaasAssinaturaId && asaas.ativo()) {
      await asaas.atualizarAssinatura(c.asaasAssinaturaId, { valor: valorDoCiclo(c.plano, c.cicloAssinatura, 0) })
        .catch((e) => console.error('[assinatura/desconto] asaas', e?.message));
    }
    if (c) await require('./mercadoPagoCartao').acertarValor(d.clienteId).catch((e) => console.error('[assinatura/desconto] cartão', e?.statusMp || e?.status, e?.message));
    if (c) await avisar(d.clienteId, { titulo: 'Desconto do cupom terminou', mensagem: 'A partir da próxima fatura a mensalidade volta ao preço do seu plano.', whatsapp: false });
  }
  const resto = lista.filter((d) => new Date(d.ate) > agora);
  await prisma.configPlataforma.update({ where: { chave: CHAVE_DESCONTOS }, data: { valor: resto } });
  return vencidos.length;
}

/** Cancelou antes de pagar e o teste ainda vale? PURA. */
function voltaAoTeste(cliente, agora = new Date()) {
  return cliente?.statusAssinatura === 'AGUARDANDO_PAGAMENTO' && Boolean(cliente.trialAte) && new Date(cliente.trialAte) > agora;
}

/** Estende o teste gratis (admin). */
async function estenderTeste(clienteId, dias = 7, agora = new Date()) {
  const c = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { trialAte: true, statusAssinatura: true } });
  if (!c) throw Object.assign(new Error('Cliente nao encontrado.'), { code: 'P2025' });
  const base = c.trialAte && new Date(c.trialAte) > agora ? new Date(c.trialAte) : agora;
  return prisma.cliente.update({
    where: { id: clienteId },
    data: { statusAssinatura: 'TRIAL', trialAte: new Date(base.getTime() + dias * DIA_MS) },
    select: { id: true, statusAssinatura: true, trialAte: true },
  });
}

/**
 * Qual fatura local recebe uma cobranca do Asaas. PURA (testavel).
 * - Achou pelo id da cobranca -> atualiza essa.
 * - Senao, a do mes (competencia): sem id externo -> adota; com OUTRO id:
 *   evento de cancelamento/estorno (de outra cobranca) nao mexe nela; fatura
 *   ja paga nao e trocada; cobranca nova paga (ou fatura do mes cancelada)
 *   passa a ser a da fatura; o resto e ignorado.
 * - Sem fatura no mes -> cria.
 * @returns {{acao:'atualizar'|'criar'|'ignorar', fatura:Object|null, motivo?:string}}
 */
function escolherFatura({ porId, porCompetencia, status }) {
  if (porId) return { acao: 'atualizar', fatura: porId };
  if (!porCompetencia) return { acao: 'criar', fatura: null };
  if (!porCompetencia.cobrancaExternaId) {
    // Paga a mao (sem id) e chega o cancelamento da cobranca do Asaas: nao despaga.
    if (porCompetencia.status === 'PAGA' && status === 'CANCELADA') return { acao: 'ignorar', fatura: porCompetencia, motivo: 'fatura do mes ja paga' };
    return { acao: 'atualizar', fatura: porCompetencia };
  }
  if (status === 'CANCELADA') return { acao: 'ignorar', fatura: porCompetencia, motivo: 'cancelamento de outra cobranca do mes' };
  if (porCompetencia.status === 'PAGA') return { acao: 'ignorar', fatura: porCompetencia, motivo: 'fatura do mes ja paga por outra cobranca' };
  if (status === 'PAGA' || porCompetencia.status === 'CANCELADA') return { acao: 'atualizar', fatura: porCompetencia };
  return { acao: 'ignorar', fatura: porCompetencia, motivo: 'fatura do mes ja ligada a outra cobranca' };
}

/**
 * Espelha uma cobranca do Asaas como fatura local (cria ou atualiza).
 * Devolve a fatura + `statusAnterior` (e `ignorada: true` quando a cobranca
 * nao mexeu em nada) pra quem chama saber se ela acabou de ser paga.
 * @param {string} clienteId
 * @param {{ id: string, value: number, dueDate: string, status: string, invoiceUrl?: string, billingType?: string, paymentDate?: string }} pg
 */
async function sincronizarCobranca(clienteId, pg, { tentouDeNovo = false } = {}) {
  const vencimento = new Date(`${pg.dueDate}T12:00:00-03:00`);
  const competencia = competenciaDe(vencimento);
  // Cobranca apagada no Asaas volta com deleted: true e o status de antes
  // (ex.: PENDING): conta como cancelada.
  const status = pg.deleted === true ? 'CANCELADA'
    : ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'].includes(pg.status) ? 'PAGA'
    : pg.status === 'OVERDUE' ? 'VENCIDA'
      // Contestacao (chargeback) conta como estorno; se o Asaas ganhar a
      // disputa a cobranca volta a RECEIVED e a fatura volta a PAGA.
      : ['REFUNDED', 'DELETED', 'CANCELLED', 'CANCELED', 'CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE'].includes(pg.status) ? 'CANCELADA'
        : 'ABERTA';

  // Casa primeiro pelo id da cobranca; so pela competencia quando a fatura do
  // mes ainda nao tem id externo (ver escolherFatura).
  const porId = await prisma.faturaAssinatura.findFirst({ where: { clienteId, cobrancaExternaId: pg.id } });
  const porCompetencia = porId ? null : await prisma.faturaAssinatura.findFirst({ where: { clienteId, competencia } });
  const escolha = escolherFatura({ porId, porCompetencia, status });
  if (escolha.acao === 'ignorar') {
    console.warn(`[assinatura/fatura] cobranca ${pg.id} (${pg.status}) ignorada: ${escolha.motivo} (cliente=${clienteId}, competencia=${competencia}).`);
    return { ...escolha.fatura, ignorada: true, statusAnterior: escolha.fatura.status };
  }
  const existente = escolha.fatura;
  // A fatura do mes passou a ser de outra cobranca (ex.: cancelou e assinou
  // de novo no mesmo mes): o que era da cobranca anterior (periodo, bonus,
  // recibo, estorno, nota) nao vale pra nova.
  const trocouDeCobranca = Boolean(existente?.cobrancaExternaId && existente.cobrancaExternaId !== pg.id);
  const dados = {
    valor: Number(pg.value), vencimento, cobrancaExternaId: pg.id,
    linkPagamento: pg.invoiceUrl || null, formaPagamento: pg.billingType || null,
    ...(trocouDeCobranca ? {
      periodoInicio: null, periodoFim: null, bonusMeses: 0, cupomCodigo: null, bonusAplicadoEm: null,
      reciboUrl: null, estornoErro: null, notaFiscalId: null, notaFiscalStatus: null, notaFiscalErro: null,
    } : {}),
    ...(pg.transactionReceiptUrl ? { reciboUrl: pg.transactionReceiptUrl } : {}),
  };
  if (existente) {
    // Nunca "despaga": PAGA so sai por estorno (REFUNDED ou chargeback) desta mesma cobranca.
    const estornoDela = ['REFUNDED', 'CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE'].includes(pg.status) && existente.cobrancaExternaId === pg.id;
    const novoStatus = existente.status === 'PAGA' && !estornoDela ? 'PAGA' : status;
    if (novoStatus === 'PAGA' && existente.status !== 'PAGA') {
      // Virada pra PAGA: a tela de pagamento e o webhook podem chegar juntos.
      // So quem muda a linha no banco conta como "pagou agora" (avisa, grava
      // o periodo); o outro recebe statusAnterior PAGA e nao repete nada.
      const virou = await prisma.faturaAssinatura.updateMany({
        where: { id: existente.id, status: { not: 'PAGA' } },
        data: { ...dados, status: 'PAGA', pagaEm: new Date(pg.paymentDate || Date.now()) },
      });
      const fatura = await prisma.faturaAssinatura.findUnique({ where: { id: existente.id } });
      return { ...fatura, statusAnterior: virou.count === 1 ? existente.status : 'PAGA' };
    }
    const fatura = await prisma.faturaAssinatura.update({
      where: { id: existente.id },
      data: { ...dados, status: novoStatus, pagaEm: novoStatus === 'PAGA' ? (existente.pagaEm || new Date(pg.paymentDate || Date.now())) : null },
    });
    return { ...fatura, statusAnterior: existente.status };
  }
  try {
    const fatura = await prisma.faturaAssinatura.create({
      data: { clienteId, competencia, ...dados, status, pagaEm: status === 'PAGA' ? new Date(pg.paymentDate || Date.now()) : null },
    });
    return { ...fatura, statusAnterior: null };
  } catch (e) {
    // Outra chamada criou a fatura do mes ao mesmo tempo: refaz, agora achando ela.
    if (e?.code === 'P2002' && !tentouDeNovo) return sincronizarCobranca(clienteId, pg, { tentouDeNovo: true });
    throw e;
  }
}

// ---------- regua ----------

function diasEntre(a, b) {
  // dias corridos de b ate a, no calendario de Brasilia
  const dia = (d) => new Date(new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })).getTime();
  return Math.round((dia(a) - dia(b)) / DIA_MS);
}

/** Quadro de cobranca dos e-mails da regua: valor, vencimento e botao de pagar. */
function emailDaFatura(fatura, situacao) {
  return {
    destaque: brl(fatura.valor),
    blocos: [{ titulo: 'Fatura', linhas: [['Valor', brl(fatura.valor)], ['Vencimento', dataBr(fatura.vencimento)], ['Situação', situacao]] }],
    ...(fatura.linkPagamento ? { botao: { texto: 'Pagar agora', link: fatura.linkPagamento }, links: [] } : {}),
  };
}

function textoRegua(passo, fatura, opcoes = {}) {
  const t = textoReguaBase(passo, fatura, opcoes);
  if (!t) return t;
  const situacao = passo < 0 ? 'A vencer' : passo === 0 ? 'Vence hoje' : 'Em atraso';
  return { ...t, emailExtra: emailDaFatura(fatura, situacao) };
}

function textoReguaBase(passo, fatura, { primeira = false } = {}) {
  const link = fatura.linkPagamento ? `\nPague por aqui: ${fatura.linkPagamento}` : '\nVeja como pagar em Plano e cobrança, dentro do Sellergy.';
  const valor = brl(fatura.valor);
  if (primeira) {
    // Primeira cobranca: a assinatura so fica ativa quando ela for paga, e a
    // folga depois do vencimento e de DIAS_TOLERANCIA_PRIMEIRA dias.
    if (passo === -3) return { titulo: 'Primeira cobrança vence em 3 dias', mensagem: `A primeira cobrança do seu plano no Sellergy (${valor}) vence em ${dataBr(fatura.vencimento)}. A assinatura fica ativa assim que o pagamento for confirmado.${link}` };
    if (passo === 0) return { titulo: 'Primeira cobrança vence hoje', mensagem: `A primeira cobrança do seu plano no Sellergy (${valor}) vence hoje.${link}` };
    const faltam = DIAS_TOLERANCIA_PRIMEIRA - passo;
    if (faltam <= 0) return null; // ja ficou so para consulta (aviso proprio em recalcularStatus)
    return { titulo: 'Primeira cobrança em aberto', mensagem: `A primeira cobrança do seu plano (${valor}) venceu em ${dataBr(fatura.vencimento)}. Pague em até ${faltam} ${faltam === 1 ? 'dia' : 'dias'} para a conta não ficar só para consulta.${link}` };
  }
  if (passo === -3) return { titulo: 'Sua fatura vence em 3 dias', mensagem: `A mensalidade do Sellergy (${valor}) vence em ${dataBr(fatura.vencimento)}.${link}` };
  if (passo === 0) return { titulo: 'Sua fatura vence hoje', mensagem: `A mensalidade do Sellergy (${valor}) vence hoje.${link}` };
  if (passo === 7) {
    return { titulo: 'Último aviso antes de limitar a conta', mensagem: `A mensalidade (${valor}) está em atraso há 7 dias. Em ${DIAS_ATE_SUSPENDER - 7} dias a conta fica só para consulta.${link}` };
  }
  return { titulo: 'Mensalidade em atraso', mensagem: `A mensalidade do Sellergy (${valor}) venceu em ${dataBr(fatura.vencimento)}. Regularize para não ter a conta limitada.${link}` };
}

async function rodarRegua(agora = new Date()) {
  let enviados = 0;
  const faturas = await prisma.faturaAssinatura.findMany({
    where: {
      status: { in: ['ABERTA', 'VENCIDA'] },
      vencimento: { gte: new Date(agora.getTime() - 8 * DIA_MS), lte: new Date(agora.getTime() + 4 * DIA_MS) },
      cliente: { statusAssinatura: { not: 'CANCELADA' } },
    },
    select: { id: true, clienteId: true, valor: true, vencimento: true, linkPagamento: true, avisosRegua: true, cliente: { select: { statusAssinatura: true } } },
  });
  for (const f of faturas) {
    const passo = diasEntre(agora, f.vencimento);
    const jaAvisados = Array.isArray(f.avisosRegua) ? f.avisosRegua : [];
    if (!REGUA.includes(passo) || jaAvisados.includes(passo)) continue;
    const texto = textoRegua(passo, f, { primeira: f.cliente?.statusAssinatura === 'AGUARDANDO_PAGAMENTO' });
    if (!texto) continue;
    await avisar(f.clienteId, { ...texto, dados: { faturaId: f.id } });
    await prisma.faturaAssinatura.update({ where: { id: f.id }, data: { avisosRegua: [...jaAvisados, passo] } });
    enviados += 1;
  }
  return enviados;
}

/** Rotina diaria. Devolve um resumo pra log. */
async function processarAssinaturas(agora = new Date()) {
  const resumo = { faturasGeradas: 0, faturasVencidas: 0, statusAlterados: 0, avisosTrial: 0, avisosRegua: 0, descontosEncerrados: 0, bonusAplicados: 0, cancelamentosEncerrados: 0, notasEmitidas: 0, conferidosNoAsaas: 0 };

  // 1. Faturas a gerar (so modo manual: no automatico quem gera e o Asaas).
  const limite = new Date(agora.getTime() + DIAS_ANTES_PARA_FATURAR * DIA_MS);
  const aFaturar = await prisma.cliente.findMany({
    where: { statusAssinatura: { in: ['ATIVA', 'ATRASADA'] }, asaasAssinaturaId: null, proximaCobrancaEm: { lte: limite } },
    select: { id: true, plano: true, mensalidade: true, cicloAssinatura: true, proximaCobrancaEm: true },
  });
  for (const c of aFaturar) {
    await gerarFatura(c, c.proximaCobrancaEm);
    resumo.faturasGeradas += 1;
  }

  // 2. Abertas que venceram.
  const venc = await prisma.faturaAssinatura.updateMany({ where: { status: 'ABERTA', vencimento: { lt: new Date(agora.getTime() - DIA_MS) } }, data: { status: 'VENCIDA' } });
  resumo.faturasVencidas = venc.count;

  // 3. Status de quem tem fatura vencida ou estava atrasado/suspenso.
  const afetados = await prisma.cliente.findMany({
    where: { OR: [{ statusAssinatura: { in: ['ATRASADA', 'SUSPENSA'] } }, { faturasAssinatura: { some: { status: 'VENCIDA' } } }] },
    select: { id: true, statusAssinatura: true },
  });
  for (const c of afetados) {
    const novo = await recalcularStatus(c.id, agora);
    if (novo && novo !== c.statusAssinatura) resumo.statusAlterados += 1;
  }

  // 3b. Cupom com prazo que acabou.
  resumo.descontosEncerrados = await reverterDescontosVencidos(agora);
  // 3c. Mes gratis do cupom anual que nao chegou ao Asaas.
  resumo.bonusAplicados = await aplicarBonusPendentes(agora);
  // 3c2. O que o aviso do Asaas nao contou (assinatura apagada, fatura paga ou apagada).
  const conferido = await conferirComAsaas(agora).catch((e) => {
    console.error('[assinatura/conferir]', e?.message);
    return { assinaturas: 0, faturas: 0 };
  });
  resumo.conferidosNoAsaas = conferido.assinaturas + conferido.faturas;
  // 3c3. Pix do Mercado Pago pago que nem a tela nem o aviso pegaram.
  resumo.pagasNoMercadoPago = await mpPlanos.conferirAbertas().catch((e) => {
    console.error('[assinatura/mercado-pago]', e?.message);
    return 0;
  });
  // 3c4. Cobrancas do cartao recorrente (Mercado Pago) que o aviso nao trouxe.
  resumo.pagasNoCartao = await require('./mercadoPagoCartao').conferirTodos().catch((e) => {
    console.error('[assinatura/mercado-pago-cartao]', e?.message);
    return 0;
  });
  // 3d. Cancelamento agendado cujo periodo pago acabou.
  resumo.cancelamentosEncerrados = await encerrarCancelamentosAgendados(agora);
  // 3e. Nota fiscal das faturas pagas (quando ligada no CRM).
  resumo.notasConferidas = await require('./notaFiscal').atualizarNotasEmAndamento().catch((e) => {
    console.error('[assinatura/rotina] notas em andamento', e?.message);
    return 0;
  });
  resumo.notasEmitidas = await require('./notaFiscal').emitirNotasPendentes(agora).catch((e) => {
    console.error('[assinatura/nota] rotina', e?.message);
    return 0;
  });

  // 4a. Regua de cobranca.
  resumo.avisosRegua = await rodarRegua(agora);

  // 4b. Teste gratis acabando (3 e 1 dia antes) ou acabado hoje.
  const trials = await prisma.cliente.findMany({
    where: { statusAssinatura: 'TRIAL', trialAte: { lte: new Date(agora.getTime() + 3 * DIA_MS), gte: new Date(agora.getTime() - DIA_MS) } },
    select: { id: true, plano: true, statusAssinatura: true, trialAte: true },
  });
  for (const c of trials) {
    const s = situacaoAssinatura(c, agora);
    if (s.diasRestantesTrial === 3 || s.diasRestantesTrial === 1) {
      await avisar(c.id, { titulo: 'Seu teste grátis está acabando', mensagem: `Faltam ${s.diasRestantesTrial} dia(s) dos ${DIAS_DE_TRIAL} dias grátis. Escolha um plano para continuar sem interrupção: seus dados ficam do jeito que estão. Se assinar agora, a primeira cobrança só vence no fim do teste.` });
      resumo.avisosTrial += 1;
    } else if (s.aviso === 'TRIAL_VENCIDO') {
      await avisar(c.id, { titulo: 'Seu teste grátis terminou', mensagem: 'Seus dados estão salvos. Escolha um plano para voltar a registrar vendas e agendamentos.' });
      resumo.avisosTrial += 1;
    }
  }
  return resumo;
}

/** Roda uma vez por dia (09:00, horario de gente) no worker. */
function iniciarRotinaAssinaturas({ hora = 9 } = {}) {
  let timer = null;
  const rodar = async () => {
    try {
      const r = await processarAssinaturas();
      console.log('[assinaturas]', JSON.stringify(r));
      const { limparEnquetesAntigas } = require('../services/baileys/gerenciadorConexao');
      await limparEnquetesAntigas().catch(() => {});
    } catch (e) {
      console.error('[assinaturas] rotina falhou:', e?.message);
    }
  };
  const agendarProxima = () => {
    const agora = new Date();
    const proxima = new Date(agora);
    proxima.setHours(hora, 0, 0, 0);
    if (proxima <= agora) proxima.setDate(proxima.getDate() + 1);
    timer = setTimeout(async () => { await rodar(); agendarProxima(); }, proxima.getTime() - agora.getTime());
  };
  agendarProxima();
  return () => clearTimeout(timer);
}

module.exports = {
  competenciaDe,
  somarUmMes,
  somarMeses,
  valorDoCiclo,
  valorDaFatura,
  gerarFatura,
  recalcularStatus,
  marcarFaturaPaga,
  assinarPlano,
  statusAoAssinar,
  cancelarAssinatura,
  voltaAoTeste,
  estenderTeste,
  registrarDescontoTemporario,
  reverterDescontosVencidos,
  sincronizarCobranca,
  escolherFatura,
  periodoDaFatura,
  registrarPeriodoPago,
  aplicarBonusNoAsaas,
  faturaDeArrependimento,
  manterAssinatura,
  encerrarCancelamentosAgendados,
  conferirComAsaas,
  DIAS_ARREPENDIMENTO,
  cicloDaFatura,
  aplicarBonusPendentes,
  bonusAoAssinar,
  descricaoAssinatura,
  atualizarPeriodoPagoAte,
  textoRegua,
  rodarRegua,
  diasEntre,
  processarAssinaturas,
  iniciarRotinaAssinaturas,
  DIAS_ANTES_PARA_FATURAR,
  REGUA,
};
