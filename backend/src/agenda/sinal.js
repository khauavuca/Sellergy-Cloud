// =====================================================================
// SINAL POR PIX — parte do valor paga na hora de agendar.
// =====================================================================
//   - Percentual: Produto.sinalPercentual (null = padrao do negocio;
//     0 = esse servico nao cobra) > Cliente.sinalPadraoPct.
//   - So cobra se o negocio tem recebimento configurado (ConfiguracaoPagamento
//     ativa). Sem isso o agendamento segue normal e a tela explica.
//   - Cobranca origem AGENDAMENTO (refId = agendamentoId) pelo pagamentoService.
//   - Prazo: 4 h (padrao), nunca depois do horario. Muito em cima da hora
//     (menos de 30 min) nao cobra.
//   - Pago (pagamentoHooks/agendamento.js): sinalStatus PAGO, confirma o
//     horario, lanca a receita e avisa.
//   - Venceu sem pagar (tarefa): libera o horario (CANCELED), avisa a cliente,
//     e a vaga vai pra fila de encaixe.
//   - Ao concluir, o sinal pago abate do valor cobrado no balcao.
// sinalStatus: PENDENTE | PAGO | EXPIRADO | CANCELADO | DEVOLVIDO
// =====================================================================

const prisma = require('../prisma');
const { criarNotificacao } = require('../utils/notificacoes');
const { round2, brl, diaHoraTexto, horaTexto, primeiroNome } = require('./utilAgenda');

const PRAZO_PADRAO_HORAS = 4;
const ANTECEDENCIA_MINIMA_MIN = 30;
const VALOR_MINIMO = 1;

// ---------------------------------------------------------------------
// Regras puras
// ---------------------------------------------------------------------

/** Percentual efetivo: o do servico vence o do negocio (0 no servico = nao cobra). */
function percentualSinal({ pctServico = null, pctNegocio = null }) {
  const valido = (v) => Number.isFinite(Number(v)) && v !== null && v !== '';
  const pct = valido(pctServico) ? Number(pctServico) : (valido(pctNegocio) ? Number(pctNegocio) : 0);
  return Math.min(100, Math.max(0, Math.round(pct)));
}

function valorSinal({ preco, pct }) {
  const v = round2((Number(preco) || 0) * (Number(pct) || 0) / 100);
  return v >= VALOR_MINIMO ? v : 0;
}

/**
 * Ate quando a cliente pode pagar: agora + 4 h, nunca depois do horario.
 * Retorna null quando o horario esta perto demais pra cobrar sinal.
 */
function prazoDoSinal({ agora = new Date(), dataAgendamento, horas = PRAZO_PADRAO_HORAS }) {
  const inicio = new Date(dataAgendamento).getTime();
  if (!Number.isFinite(inicio) || inicio - agora.getTime() < ANTECEDENCIA_MINIMA_MIN * 60000) return null;
  return new Date(Math.min(agora.getTime() + horas * 3600000, inicio));
}

/** Quanto falta pagar no balcao depois do sinal pago. */
function valorAposSinal({ preco, sinalValor, sinalStatus }) {
  const total = Number(preco) || 0;
  if (sinalStatus !== 'PAGO') return round2(total);
  return round2(Math.max(0, total - (Number(sinalValor) || 0)));
}

// ---------------------------------------------------------------------
// Banco
// ---------------------------------------------------------------------

async function pagamentoConfigurado(clienteId) {
  const c = await prisma.configuracaoPagamento.findUnique({ where: { clienteId }, select: { ativo: true } });
  return !!c?.ativo;
}

/** Percentual que vale pra este servico neste negocio. */
async function percentualDoServico(clienteId, produtoId) {
  const [cliente, produto] = await Promise.all([
    prisma.cliente.findUnique({ where: { id: clienteId }, select: { sinalPadraoPct: true } }),
    produtoId ? prisma.produto.findFirst({ where: { id: produtoId, clienteId }, select: { sinalPercentual: true } }) : null,
  ]);
  return percentualSinal({ pctServico: produto?.sinalPercentual ?? null, pctNegocio: cliente?.sinalPadraoPct ?? null });
}

async function enviarWhats(msg) {
  try {
    const { enviarMensagemTenant } = require('../services/mensagemTenant');
    return await enviarMensagemTenant(msg);
  } catch (e) {
    console.error('[sinal] whatsapp', e?.message);
    return { ok: false };
  }
}

/**
 * Cobra o sinal de um agendamento recem-criado. Nunca lanca: se algo falha o
 * agendamento continua valendo, sem sinal, e o motivo volta pra tela.
 * @returns {Promise<{ cobrado: boolean, motivo?: string, sinal?: object }>}
 */
async function cobrarSinal({ agendamento, produtoId = null, pct = null, agora = new Date(), enviarWhatsapp = true, cpfCnpj = null }) {
  try {
    const clienteId = agendamento.clienteId;
    if (!(await pagamentoConfigurado(clienteId))) return { cobrado: false, motivo: 'SEM_PAGAMENTO' };
    const percentual = pct != null ? percentualSinal({ pctServico: pct }) : await percentualDoServico(clienteId, produtoId);
    const valor = valorSinal({ preco: agendamento.preco, pct: percentual });
    if (!valor) return { cobrado: false, motivo: 'SEM_SINAL' };
    const expiraEm = prazoDoSinal({ agora, dataAgendamento: agendamento.data });
    if (!expiraEm) return { cobrado: false, motivo: 'MUITO_PERTO' };

    const { criarCobranca, leadPorTelefone } = require('../services/pagamentoService');
    // Lead de quem paga (CPF pro Asaas): o do agendamento ou o achado pelo telefone.
    const leadId = agendamento.leadId || (await leadPorTelefone(clienteId, agendamento.telefoneCliente))?.id || null;
    const cobranca = await criarCobranca({
      clienteId, origem: 'AGENDAMENTO', refId: agendamento.id, valor, metodo: 'PIX',
      descricao: `Sinal: ${agendamento.servico || 'agendamento'} em ${diaHoraTexto(agendamento.data)}`,
      vencimento: expiraEm.toISOString(),
      // Asaas pede CPF/CNPJ: o do lead (agendamento.leadId) ou o digitado na tela.
      leadId,
      pagador: { nome: agendamento.nomeCliente, telefone: agendamento.telefoneCliente || undefined, cpfCnpj: cpfCnpj || undefined },
    });

    // Token do link publico (pra cliente acompanhar o pagamento pela pagina).
    let token = agendamento.tokenConfirmacao;
    if (!token) token = require('crypto').randomBytes(18).toString('base64url');
    await prisma.agendamento.update({
      where: { id: agendamento.id },
      data: { sinalValor: valor, sinalStatus: 'PENDENTE', sinalCobrancaId: cobranca.id, sinalExpiraEm: expiraEm, tokenConfirmacao: token },
    });
    await prisma.historicoAgendamento.create({
      data: { agendamentoId: agendamento.id, acao: 'EDITADO', alteracoes: { sinal: { de: null, para: `${brl(valor)} por Pix, até ${diaHoraTexto(expiraEm)}` } }, origem: 'SINAL' },
    }).catch(() => {});

    if (enviarWhatsapp && agendamento.telefoneCliente && cobranca.qrCode) {
      const texto = `Oi, ${primeiroNome(agendamento.nomeCliente)}! Seu horário está reservado: ${agendamento.servico || 'atendimento'}, ${diaHoraTexto(agendamento.data)}.\n`
        + `Pra garantir, pague o sinal de ${brl(valor)} por Pix. O resto você paga no atendimento. Se não pagar até ${horaTexto(expiraEm)}, o horário volta pra agenda.\n\n`
        + `Pix copia e cola:\n${cobranca.qrCode}`
        + (cobranca.linkUrl ? `\n\nOu pague por aqui: ${cobranca.linkUrl}` : '');
      await enviarWhats({ clienteId, para: agendamento.telefoneCliente, texto, tipo: 'conversa' });
    }

    return {
      cobrado: true,
      sinal: {
        valor, status: 'PENDENTE', expiraEm, cobrancaId: cobranca.id, token,
        qrCode: cobranca.qrCode || null, qrCodeBase64: cobranca.qrCodeBase64 || null, linkUrl: cobranca.linkUrl || null,
      },
    };
  } catch (e) {
    if (e?.codigo === 'PAGADOR_SEM_CPF') return { cobrado: false, motivo: 'SEM_CPF' };
    if (e?.codigo === 'CPF_CNPJ_INVALIDO') return { cobrado: false, motivo: 'CPF_INVALIDO' };
    console.error('[sinal] cobrar', e?.message);
    return { cobrado: false, motivo: 'FALHA_COBRANCA' };
  }
}

/** Sinal pago (gancho da cobranca). Idempotente. */
async function sinalPago(cobranca) {
  const ag = await prisma.agendamento.findFirst({ where: { id: cobranca.refId, clienteId: cobranca.clienteId } });
  if (!ag) return;
  if (ag.sinalStatus === 'PAGO') return;

  const confirmar = ag.status === 'PENDING';
  const mudou = await prisma.agendamento.updateMany({
    where: { id: ag.id, sinalStatus: { not: 'PAGO' } },
    data: {
      sinalStatus: 'PAGO', sinalValor: ag.sinalValor ?? cobranca.valor,
      ...(confirmar ? { status: 'CONFIRMED', confirmadoEm: new Date(), confirmadoPor: 'SINAL_PIX' } : {}),
    },
  });
  if (mudou.count === 0) return;

  // Dinheiro entrou: receita paga (sem caixa fisico — veio por Pix).
  await prisma.lancamentoFinanceiro.create({
    data: {
      clienteId: ag.clienteId, leadId: ag.leadId || null,
      descricao: `Sinal por ${cobranca.metodo === 'PIX' ? 'Pix' : 'cartão'}: ${ag.nomeCliente}${ag.servico ? ` · ${ag.servico}` : ''}`,
      valor: cobranca.valor, tipo: 'RECEITA', status: 'PAGO', metodoPagamento: cobranca.metodo === 'PIX' ? 'PIX' : 'CREDITO',
      dataVencimento: new Date(), dataPagamento: cobranca.pagoEm || new Date(),
    },
  });
  await prisma.historicoAgendamento.create({
    data: {
      agendamentoId: ag.id, acao: 'STATUS_MUDADO', usuarioNome: 'Cliente', origem: 'SINAL',
      alteracoes: { sinal: { de: ag.sinalStatus, para: 'PAGO' }, ...(confirmar ? { status: { de: 'PENDING', para: 'CONFIRMED' } } : {}) },
    },
  }).catch(() => {});

  if (ag.status === 'CANCELED') {
    // Pagou depois do prazo: o horario ja foi liberado. Avisa o dono pra resolver.
    await criarNotificacao(prisma, {
      clienteId: ag.clienteId, tipo: 'GENERICA', titulo: 'Sinal pago depois do prazo',
      mensagem: `${ag.nomeCliente} pagou o sinal de ${brl(cobranca.valor)}, mas o horário de ${diaHoraTexto(ag.data)} já tinha sido liberado. Combine um novo horário ou devolva o valor.`,
      link: '/app/agenda', dados: { agendamentoId: ag.id },
    }).catch(() => {});
    return;
  }

  await criarNotificacao(prisma, {
    clienteId: ag.clienteId, tipo: 'GENERICA', titulo: 'Sinal pago',
    mensagem: `${ag.nomeCliente} pagou o sinal de ${brl(cobranca.valor)}. Horário de ${diaHoraTexto(ag.data)} confirmado.`,
    link: '/app/agenda', dados: { agendamentoId: ag.id },
  }).catch(() => {});
  if (ag.telefoneCliente) {
    const resto = valorAposSinal({ preco: ag.preco, sinalValor: cobranca.valor, sinalStatus: 'PAGO' });
    await enviarWhats({
      clienteId: ag.clienteId, para: ag.telefoneCliente, tipo: 'conversa',
      texto: `Recebemos ${brl(cobranca.valor)}. Horário garantido: ${diaHoraTexto(ag.data)}.${resto > 0 ? ` No atendimento você paga ${brl(resto)}.` : ''}`,
    });
  }
}

/** Tarefa do worker: sinal vencido libera o horario. */
async function expirarSinais(agora = new Date()) {
  const vencidos = await prisma.agendamento.findMany({
    where: { sinalStatus: 'PENDENTE', sinalExpiraEm: { lte: agora }, status: { in: ['PENDING', 'CONFIRMED'] } },
    take: 200,
  });
  let liberados = 0;
  for (const ag of vencidos) {
    // Confirmado na mao pela equipe = a equipe dispensou o sinal: so encerra
    // a cobranca, sem soltar o horario.
    const liberar = ag.status === 'PENDING';
    const mudou = await prisma.agendamento.updateMany({
      where: { id: ag.id, sinalStatus: 'PENDENTE' },
      data: { sinalStatus: 'EXPIRADO', ...(liberar ? { status: 'CANCELED' } : {}) },
    });
    if (mudou.count === 0) continue; // pagou no meio do caminho
    if (ag.sinalCobrancaId) {
      await prisma.cobranca.updateMany({ where: { id: ag.sinalCobrancaId, status: 'PENDENTE' }, data: { status: 'EXPIRADO' } }).catch(() => {});
    }
    if (!liberar) continue;
    liberados += 1;
    await prisma.historicoAgendamento.create({
      data: {
        agendamentoId: ag.id, acao: 'STATUS_MUDADO', usuarioNome: 'Sistema', origem: 'SINAL',
        alteracoes: { status: { de: ag.status, para: 'CANCELED' }, motivo: 'Sinal não pago no prazo' },
      },
    }).catch(() => {});
    await criarNotificacao(prisma, {
      clienteId: ag.clienteId, tipo: 'GENERICA', titulo: 'Sinal não pago: horário liberado',
      mensagem: `${ag.nomeCliente} não pagou o sinal até ${horaTexto(ag.sinalExpiraEm)}. O horário de ${diaHoraTexto(ag.data)} voltou pra agenda.`,
      link: '/app/agenda', dados: { agendamentoId: ag.id },
    }).catch(() => {});
    if (ag.telefoneCliente) {
      await enviarWhats({
        clienteId: ag.clienteId, para: ag.telefoneCliente, tipo: 'conversa',
        texto: `Oi, ${primeiroNome(ag.nomeCliente)}! O sinal do horário de ${diaHoraTexto(ag.data)} não foi pago a tempo, então o horário voltou pra agenda. Se ainda quiser, é só marcar de novo.`,
      });
    }
    await require('./encaixe').registrarVaga(ag, { agora });
  }
  return { liberados };
}

/** Cancelou antes de pagar: a cobranca pendente nao vale mais. */
async function cancelarSinalPendente(agendamento) {
  if (agendamento?.sinalStatus !== 'PENDENTE') return;
  await prisma.agendamento.updateMany({ where: { id: agendamento.id, sinalStatus: 'PENDENTE' }, data: { sinalStatus: 'CANCELADO' } });
  if (agendamento.sinalCobrancaId) {
    await prisma.cobranca.updateMany({ where: { id: agendamento.sinalCobrancaId, status: 'PENDENTE' }, data: { status: 'CANCELADO' } }).catch(() => {});
  }
}

/**
 * O sinal pago volta sozinho? So em horario que ainda ia acontecer (marcado ou
 * confirmado, no futuro). Atendimento ja feito ou horario que ja passou (falta)
 * nao devolve sozinho: ai e decisao do dono. PURA.
 */
function devolveSinal(agendamento, agora = new Date()) {
  if (!agendamento || agendamento.sinalStatus !== 'PAGO' || !agendamento.sinalCobrancaId) return false;
  if (!['PENDING', 'CONFIRMED'].includes(agendamento.status)) return false;
  return new Date(agendamento.data).getTime() > new Date(agora).getTime();
}

const MODOS_DEVOLUCAO = ['AUTOMATICA', 'MANUAL'];
/** Parametro do negocio (Configuracoes): devolucao AUTOMATICA (padrao) ou MANUAL. PURA. */
function modoDevolucao(cliente) {
  return MODOS_DEVOLUCAO.includes(cliente?.sinalDevolucao) ? cliente.sinalDevolucao : 'AUTOMATICA';
}

/**
 * Horario cancelado com o sinal JA PAGO: devolve o dinheiro pelo provedor
 * (Pix volta pra conta, cartao e estornado). Trava no banco (PAGO -> DEVOLVIDO)
 * pra dois cancelamentos nao devolverem duas vezes. Se o provedor recusar,
 * volta pra PAGO e o dono e avisado pra devolver na mao.
 * Negocio com devolucao MANUAL: nao devolve; avisa o dono, que decide na Agenda
 * (botao "Devolver sinal", que chama aqui com `pedidoDoDono`).
 * @returns {Promise<{devolvido:boolean, valor?:number, motivo?:string}>}
 */
async function devolverSinalPago(agendamento, { motivo = 'Horário cancelado', agora = new Date(), pedidoDoDono = false } = {}) {
  if (pedidoDoDono) {
    // O dono mandou devolver: vale pra horario ja cancelado ou que ja passou.
    if (agendamento?.sinalStatus !== 'PAGO' || !agendamento.sinalCobrancaId) return { devolvido: false, motivo: 'NAO_DEVOLVE' };
  } else {
    if (!devolveSinal(agendamento, agora)) return { devolvido: false, motivo: 'NAO_DEVOLVE' };
    const negocio = await prisma.cliente.findUnique({ where: { id: agendamento.clienteId }, select: { sinalDevolucao: true } });
    if (modoDevolucao(negocio) === 'MANUAL') {
      await criarNotificacao(prisma, {
        clienteId: agendamento.clienteId, tipo: 'GENERICA', titulo: 'Horário cancelado com sinal pago',
        mensagem: `${agendamento.nomeCliente} tinha pago ${brl(agendamento.sinalValor)} de sinal pelo horário de ${diaHoraTexto(agendamento.data)}, que foi cancelado. Abra o horário na Agenda para devolver o sinal ou combine com a cliente.`,
        link: '/app/agenda', dados: { agendamentoId: agendamento.id },
      }).catch(() => {});
      return { devolvido: false, motivo: 'MANUAL' };
    }
  }
  const travou = await prisma.agendamento.updateMany({ where: { id: agendamento.id, sinalStatus: 'PAGO' }, data: { sinalStatus: 'DEVOLVIDO' } });
  if (travou.count === 0) return { devolvido: false, motivo: 'JA_TRATADO' };
  const cobranca = await prisma.cobranca.findFirst({ where: { id: agendamento.sinalCobrancaId, clienteId: agendamento.clienteId } });
  const valor = Number(cobranca?.valor ?? agendamento.sinalValor) || 0;
  const naMao = async (porque) => {
    await prisma.agendamento.updateMany({ where: { id: agendamento.id, sinalStatus: 'DEVOLVIDO' }, data: { sinalStatus: 'PAGO' } });
    await criarNotificacao(prisma, {
      clienteId: agendamento.clienteId, tipo: 'GENERICA', titulo: 'Devolva o sinal desta cliente',
      mensagem: `O horário de ${agendamento.nomeCliente} (${diaHoraTexto(agendamento.data)}) foi cancelado com o sinal de ${brl(valor)} já pago, e a devolução automática não funcionou. Devolva o valor pelo seu banco.`,
      link: '/app/agenda', dados: { agendamentoId: agendamento.id },
    }).catch(() => {});
    return { devolvido: false, valor, motivo: porque };
  };
  if (!cobranca || cobranca.status !== 'PAGO' || !cobranca.provedorCobrancaId) return naMao('SEM_COBRANCA');
  try {
    const tenant = await require('../services/pagamentoService').provedorDoTenant(agendamento.clienteId);
    if (tenant.config.provedor !== cobranca.provedor) return naMao('PROVEDOR_MUDOU');
    await tenant.psp.estornar(cobranca.provedorCobrancaId);
  } catch (e) {
    console.error('[sinal] devolucao', agendamento.id, e?.message);
    return naMao('PROVEDOR_RECUSOU');
  }
  // Direto no banco (o webhook de estorno, se vier depois, ja encontra ESTORNADO).
  await prisma.cobranca.updateMany({ where: { id: cobranca.id, status: 'PAGO' }, data: { status: 'ESTORNADO' } });
  // A receita do sinal sai do financeiro (mesma descricao gravada em sinalPago).
  const receita = await prisma.lancamentoFinanceiro.findFirst({
    where: { clienteId: agendamento.clienteId, leadId: agendamento.leadId || null, tipo: 'RECEITA', status: 'PAGO', valor: cobranca.valor, descricao: { startsWith: 'Sinal por ' } },
    orderBy: { criadoEm: 'desc' }, select: { id: true },
  }).catch(() => null);
  if (receita) {
    await prisma.lancamentoFinanceiro.updateMany({ where: { id: receita.id, status: 'PAGO' }, data: { status: 'CANCELADO' } }).catch((e) => console.error('[sinal] lancamento', e?.message));
  }
  await prisma.historicoAgendamento.create({
    data: { agendamentoId: agendamento.id, acao: 'EDITADO', usuarioNome: 'Sistema', origem: 'SINAL', alteracoes: { sinal: { de: 'PAGO', para: `DEVOLVIDO (${brl(valor)})` }, motivo } },
  }).catch(() => {});
  await criarNotificacao(prisma, {
    clienteId: agendamento.clienteId, tipo: 'GENERICA', titulo: 'Sinal devolvido',
    mensagem: `O horário de ${agendamento.nomeCliente} (${diaHoraTexto(agendamento.data)}) foi cancelado e o sinal de ${brl(valor)} foi devolvido.`,
    link: '/app/agenda', dados: { agendamentoId: agendamento.id },
  }).catch(() => {});
  if (agendamento.telefoneCliente) {
    await enviarWhats({
      clienteId: agendamento.clienteId, para: agendamento.telefoneCliente, tipo: 'conversa',
      texto: `Seu horário de ${diaHoraTexto(agendamento.data)} foi cancelado e devolvemos o sinal de ${brl(valor)}. ${cobranca.metodo === 'PIX' ? 'O Pix volta para a mesma conta.' : 'O estorno aparece na fatura do cartão.'}`,
    });
  }
  return { devolvido: true, valor };
}

module.exports = {
  devolverSinalPago, devolveSinal, modoDevolucao, MODOS_DEVOLUCAO,
  percentualSinal, valorSinal, prazoDoSinal, valorAposSinal,
  pagamentoConfigurado, percentualDoServico, cobrarSinal, sinalPago, expirarSinais, cancelarSinalPendente,
  PRAZO_PADRAO_HORAS,
};
