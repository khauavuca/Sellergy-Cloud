// Pacotes pro CLIENTE FINAL.
//
// Na AGENDA o pacote entra dentro do agendamento: a cliente escolhe o horario
// e, na confirmacao, leva "so esta sessao" ou o pacote; o horario escolhido
// ja e a 1a sessao e fica reservado ate o pagamento (prazo curto, como o do
// sinal). Na LOJA o pacote e item de vitrine: compra direto e agenda depois.
//
// Toda compra pelo link nasce AGUARDANDO (nao da pra usar sessao sem pagar).
// O pagamento confirmado ativa o pacote e a validade conta dali
// (pacotes.parcelaPaga). Sem pagamento no prazo vira EXPIRADO. Ela NAO e
// apagada: o Pix ou o link de cartao podem ser pagos depois do prazo, e ai o
// pagamento precisa achar a compra pra liberar o pacote.

const prisma = require('../prisma');
const pacotes = require('./pacotes');
const { temRecurso } = require('../planos/recursos');
const { mesmoTelefone, round2, diaHoraTexto, primeiroNome } = require('./utilAgenda');

const AGUARDANDO = 'AGUARDANDO';
const EXPIRADO = 'EXPIRADO';
const PRAZO_COMPRA_MS = 24 * 3600 * 1000;
// Com horario reservado o prazo e curto (o mesmo do sinal) pra nao prender a agenda.
const PRAZO_COM_HORARIO_MS = 4 * 3600 * 1000;

const falha = (status, erro, codigo, campos) => Object.assign(new Error(erro), { status, codigo, campos });

const MODOS = ['ONLINE', 'LOJA', 'AMBOS'];
/** Onde a cliente paga o pacote escolhido no link (parametro do negocio). PURA. */
function modoPagamento(cliente) {
  return MODOS.includes(cliente?.pacotePagamento) ? cliente.pacotePagamento : 'ONLINE';
}

/** Pacote pronto pra vitrine: preco, valor por sessao e economia. PURA. */
function paraVitrine(modelo, precoAvulso, extra = {}) {
  const valorSessao = round2(modelo.preco / modelo.sessoes);
  const cheio = Number.isFinite(precoAvulso) ? round2(precoAvulso * modelo.sessoes) : null;
  const economia = cheio !== null && cheio > modelo.preco ? round2(cheio - modelo.preco) : 0;
  return {
    id: modelo.id, nome: modelo.nome, servico: modelo.servico, produtoId: modelo.produtoId,
    sessoes: modelo.sessoes, preco: modelo.preco, valorSessao,
    precoAvulso: Number.isFinite(precoAvulso) ? precoAvulso : null,
    economia, descontoPct: economia > 0 ? Math.round((economia / cheio) * 100) : 0,
    validadeDias: modelo.validadeDias, intervaloMinDias: modelo.intervaloMinDias || null,
    ...extra,
  };
}

/**
 * Ate quando da pra pagar a compra. Sem horario: 24 h. Com horario reservado:
 * 4 h, e nunca depois do proprio horario. PURA.
 */
function prazoDaCompra(pacote, dataAgendamento = null) {
  const criado = new Date(pacote.criadoEm).getTime();
  if (!dataAgendamento) return new Date(criado + PRAZO_COMPRA_MS);
  return new Date(Math.min(criado + PRAZO_COM_HORARIO_MS, new Date(dataAgendamento).getTime()));
}

/** Situacao da compra pra tela do cliente. PURA. */
function situacaoDaCompra(pacote, agora = new Date(), dataAgendamento = null) {
  if (!pacote) return 'INEXISTENTE';
  if (pacote.status === 'CANCELADO') return 'CANCELADO';
  if (pacote.status === EXPIRADO) return 'EXPIRADO';
  if (pacote.status !== AGUARDANDO) return 'PAGO';
  return agora.getTime() > prazoDaCompra(pacote, dataAgendamento).getTime() ? 'EXPIRADO' : 'PENDENTE';
}

/** Pacotes a venda de um negocio (so de servico visivel no link), com a foto do servico. */
async function vitrine(cliente) {
  if (!temRecurso(cliente, 'pacotes')) return [];
  const modelos = await prisma.pacoteModelo.findMany({ where: { clienteId: cliente.id, ativo: true, produtoId: { not: null } }, orderBy: [{ servico: 'asc' }, { sessoes: 'asc' }] });
  if (modelos.length === 0) return [];
  const servicos = await prisma.produto.findMany({
    where: { clienteId: cliente.id, tipo: 'SERVICO', visibilidade: 'ATIVO', id: { in: [...new Set(modelos.map((m) => m.produtoId))] } },
    select: { id: true, imagemUrl: true, descricao: true, variacoes: { select: { preco: true } } },
  });
  const porId = new Map(servicos.map((s) => [s.id, s]));
  return modelos.filter((m) => porId.has(m.produtoId)).map((m) => {
    const s = porId.get(m.produtoId);
    // imagemUrl sai assinada pelo middleware global (bucket privado).
    return paraVitrine(m, s.variacoes.length ? Math.min(...s.variacoes.map((v) => v.preco)) : NaN, { imagemUrl: s.imagemUrl || null, descricao: s.descricao || null });
  });
}

async function qrImagemDe(qrCode) {
  if (!qrCode) return null;
  try { return await require('qrcode').toDataURL(qrCode, { margin: 1, width: 240 }); } catch { return null; }
}

/** Horario reservado junto com a compra (a 1a sessao), se houver. */
async function horarioDaCompra(pacote) {
  return prisma.agendamento.findFirst({
    where: { clienteId: pacote.clienteId, pacoteClienteId: pacote.id, status: { in: ['PENDING', 'CONFIRMED'] } },
    orderBy: { data: 'asc' }, select: { id: true, data: true, servico: true },
  });
}

/** O que a tela de pagamento precisa (sem dado de outra cliente). */
async function compraParaTela(pacote, nomeModelo) {
  const horario = pacote.status === AGUARDANDO || pacote.status === 'ATIVO' ? await horarioDaCompra(pacote) : null;
  const status = situacaoDaCompra(pacote, new Date(), pacote.status === AGUARDANDO ? horario?.data : null);
  const pendente = status === 'PENDENTE';
  const cob = pendente
    ? await prisma.cobranca.findFirst({ where: { clienteId: pacote.clienteId, origem: 'PACOTE', refId: pacote.id, status: 'PENDENTE', metodo: 'PIX' }, orderBy: { criadoEm: 'desc' }, select: { qrCode: true } })
    : null;
  return {
    id: pacote.id, status, nome: nomeModelo, sessoes: pacote.sessoesTotal, valor: pacote.valor,
    expiraEm: pendente ? prazoDaCompra(pacote, horario?.data) : null,
    qrCode: cob?.qrCode || null, qrImagem: await qrImagemDe(cob?.qrCode),
    cartao: pendente ? await require('../services/pagamentoCartao').opcoesCartao(pacote.clienteId).catch(() => null) : null,
    validoAte: status === 'PAGO' ? pacote.validoAte : null,
    horario: horario ? { data: horario.data, servico: horario.servico } : null,
  };
}

/**
 * Gera (ou tenta de novo) o Pix da compra.
 * @returns {Promise<{ ok: boolean, pedeCpf?: boolean }>}
 */
async function gerarPix(pacote, modelo, lead, cpfCnpj = null, prazo = null) {
  const ja = await prisma.cobranca.findFirst({ where: { clienteId: pacote.clienteId, origem: 'PACOTE', refId: pacote.id, status: 'PENDENTE', metodo: 'PIX', qrCode: { not: null } }, select: { id: true } });
  if (ja) return { ok: true };
  try {
    const cob = await pacotes.cobrarParcela({ pacote, nomeModelo: modelo.nome, lead, numero: 1, vencimento: prazo || prazoDaCompra(pacote), cpfCnpj });
    return { ok: Boolean(cob?.qrCode) };
  } catch (e) {
    // O banco pede CPF de quem paga: a tela pergunta e tenta de novo.
    if (e?.status === 422) return { ok: false, pedeCpf: true, erro: e.message };
    console.error('[pacotes/publico] pix', e?.message);
    return { ok: false };
  }
}

/**
 * Compra pelo link. `sessao` e a conta do cliente final (telefone confirmado).
 * Com `agendamento` (o horario que ela acabou de marcar), ele vira a 1a sessao
 * e fica preso a compra. Reaproveita a compra pendente do mesmo pacote em vez
 * de abrir outra.
 */
async function comprar({ cliente, modeloId, sessao, cpfCnpj = null, agendamento = null, produtoId = null }) {
  if (!temRecurso(cliente, 'pacotes')) throw falha(404, 'Pacote indisponível.');
  if (modoPagamento(cliente) === 'LOJA') throw falha(409, 'Esse pacote é pago na loja. Agende o horário e fale com a equipe.', 'PACOTE_NA_LOJA');
  const modelo = typeof modeloId === 'string' ? await prisma.pacoteModelo.findFirst({ where: { id: modeloId, clienteId: cliente.id, ativo: true } }) : null;
  if (!modelo) throw falha(404, 'Esse pacote não está mais à venda.');
  if (produtoId && modelo.produtoId !== produtoId) throw falha(422, 'Esse pacote é de outro serviço.', 'PACOTE_OUTRO_SERVICO', ['pacoteModeloId']);
  if (!(await require('./sinal').pagamentoConfigurado(cliente.id))) throw falha(409, 'A compra online não está disponível. Fale com o estabelecimento.', 'SEM_PAGAMENTO');

  const conta = await prisma.contaCliente.findUnique({ where: { id: sessao.contaId }, select: { nome: true, email: true } });
  const pacote = await prisma.$transaction(async (tx) => {
    await require('../utils/locks').lockClienteAdvisory(tx, cliente.id);
    let lead = agendamento?.leadId ? await tx.lead.findFirst({ where: { id: agendamento.leadId, clienteId: cliente.id }, select: { id: true, nome: true, telefone: true } }) : null;
    if (!lead) {
      const leads = await tx.lead.findMany({ where: { clienteId: cliente.id, telefone: { not: null } }, select: { id: true, nome: true, telefone: true } });
      lead = leads.find((l) => mesmoTelefone(l.telefone, sessao.telefone)) || null;
    }
    if (!lead) {
      lead = await tx.lead.create({
        data: { clienteId: cliente.id, nome: (conta?.nome || 'Cliente').slice(0, 80), telefone: sessao.telefone, email: conta?.email || null, origem: 'PACOTE', valor: 0 },
        select: { id: true, nome: true, telefone: true },
      });
    }
    // Com horario, a compra e sempre nova (o prazo conta do horario marcado).
    const aberta = agendamento ? null : await tx.pacoteCliente.findFirst({
      where: { clienteId: cliente.id, modeloId: modelo.id, leadId: lead.id, status: AGUARDANDO, criadoEm: { gte: new Date(Date.now() - PRAZO_COMPRA_MS) } },
    });
    const p = aberta || await tx.pacoteCliente.create({
      data: {
        clienteId: cliente.id, modeloId: modelo.id, leadId: lead.id, sessoesTotal: modelo.sessoes, valor: modelo.preco,
        parcelas: 1, parcelasPagas: 0, status: AGUARDANDO, validoAte: pacotes.validoAteDe(new Date(), modelo.validadeDias),
      },
    });
    if (agendamento) await tx.agendamento.update({ where: { id: agendamento.id }, data: { pacoteClienteId: p.id } });
    return { ...p, lead };
  }, { timeout: 15000 });

  const pix = await gerarPix(pacote, modelo, pacote.lead, cpfCnpj, prazoDaCompra(pacote, agendamento?.data));
  return { ...(await compraParaTela(pacote, modelo.nome)), pixFalhou: !pix.ok, pedeCpf: !!pix.pedeCpf };
}

/**
 * "Quero o pacote, pago na loja": nada e cobrado nem liberado. O horario fica
 * como sessao comum, com a anotacao no agendamento e um aviso pra equipe
 * fechar a venda quando a cliente chegar.
 */
async function pedirNaLoja({ cliente, modeloId, agendamento, produtoId }) {
  if (!temRecurso(cliente, 'pacotes')) return null;
  const modelo = typeof modeloId === 'string' ? await prisma.pacoteModelo.findFirst({ where: { id: modeloId, clienteId: cliente.id, ativo: true } }) : null;
  if (!modelo || (produtoId && modelo.produtoId !== produtoId)) return null;
  const { brl } = require('./utilAgenda');
  const nota = `Quer o pacote ${modelo.nome} (${brl(modelo.preco)}), pagamento na loja.`;
  await prisma.agendamento.update({ where: { id: agendamento.id }, data: { observacoes: nota } });
  await require('../utils/notificacoes').criarNotificacao(prisma, {
    clienteId: cliente.id, tipo: 'GENERICA', titulo: 'Cliente quer um pacote (paga na loja)',
    mensagem: `${agendamento.nomeCliente} agendou ${diaHoraTexto(agendamento.data)} e quer o pacote ${modelo.nome} (${brl(modelo.preco)}). Venda o pacote em Pacotes quando ela chegar.`,
    link: '/app/pacotes', dados: { agendamentoId: agendamento.id, modeloId: modelo.id },
  }).catch(() => {});
  return { nome: modelo.nome, preco: modelo.preco, sessoes: modelo.sessoes };
}

/** Compra pelo id (uuid que so quem comprou conhece). */
async function compraPorId(cliente, id) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return prisma.pacoteCliente.findFirst({ where: { id, clienteId: cliente.id }, include: { modelo: { select: { nome: true, validadeDias: true } } } });
}

/** Compra por id, so se ainda esta esperando pagamento (dentro do prazo). */
async function compraPendentePorId(cliente, id) {
  const pacote = await compraPorId(cliente, id);
  if (!pacote || pacote.status !== AGUARDANDO) return null;
  const horario = await horarioDaCompra(pacote);
  return situacaoDaCompra(pacote, new Date(), horario?.data) === 'PENDENTE' ? { ...pacote, prazo: prazoDaCompra(pacote, horario?.data) } : null;
}

/** Pacotes da cliente em todos os negocios (Minha conta). */
async function meusPacotes(leads, nomeDe, linkAgenda) {
  if (!leads.length) return [];
  const lista = await prisma.pacoteCliente.findMany({
    where: { leadId: { in: leads.map((l) => l.id) }, status: { in: ['ATIVO', 'ACABOU', 'VENCIDO'] } },
    include: { modelo: { select: { nome: true, servico: true } } }, orderBy: { validoAte: 'asc' }, take: 40,
  });
  const reservados = await pacotes.reservadosPorPacote(lista.map((p) => p.id));
  const agora = new Date();
  return lista
    .map((p) => {
      const situacao = pacotes.situacaoPacote(p, agora);
      const saldo = pacotes.saldoPacote(p);
      const marcadas = reservados.get(p.id) || 0;
      return {
        lugar: nomeDe(p.clienteId), nome: p.modelo.nome, servico: p.modelo.servico,
        sessoesTotal: p.sessoesTotal, sessoesUsadas: p.sessoesUsadas, saldo, marcadas, livres: Math.max(0, saldo - marcadas),
        validoAte: p.validoAte, situacao, link: situacao === 'ATIVO' ? linkAgenda(p.clienteId) : null,
      };
    })
    // Ativos primeiro; encerrados so os dos ultimos 60 dias.
    .filter((p) => p.situacao === 'ATIVO' || agora.getTime() - new Date(p.validoAte).getTime() < 60 * 24 * 3600 * 1000 || p.situacao === 'ACABOU')
    .sort((a, b) => (a.situacao === 'ATIVO' ? 0 : 1) - (b.situacao === 'ATIVO' ? 0 : 1))
    .slice(0, 20);
}

async function enviarWhats(msg) {
  try { return await require('../services/mensagemTenant').enviarMensagemTenant(msg); } catch (e) { console.error('[pacotes/publico] whatsapp', e?.message); return { ok: false }; }
}

/**
 * Rotina (a cada minuto): compra com horario reservado que passou do prazo
 * sem pagamento. A compra vira EXPIRADO e o horario volta pra agenda. As
 * cobrancas ficam como estao: pagamento atrasado ainda libera o pacote.
 */
async function expirarHorariosReservados(agora = new Date()) {
  const abertas = await prisma.pacoteCliente.findMany({ where: { status: AGUARDANDO }, select: { id: true, clienteId: true, criadoEm: true, status: true }, take: 500 });
  if (!abertas.length) return { liberados: 0 };
  const ags = await prisma.agendamento.findMany({
    where: { pacoteClienteId: { in: abertas.map((p) => p.id) }, status: { in: ['PENDING', 'CONFIRMED'] } },
    select: { id: true, clienteId: true, pacoteClienteId: true, data: true, status: true, nomeCliente: true, telefoneCliente: true, servico: true, duracao: true, especialistaId: true, leadId: true },
  });
  const porPacote = new Map(abertas.map((p) => [p.id, p]));
  let liberados = 0;
  for (const ag of ags) {
    const pacote = porPacote.get(ag.pacoteClienteId);
    if (agora.getTime() <= prazoDaCompra(pacote, ag.data).getTime()) continue;
    const mudou = await prisma.pacoteCliente.updateMany({ where: { id: pacote.id, status: AGUARDANDO }, data: { status: EXPIRADO } });
    if (mudou.count === 0) continue; // pagou no meio do caminho
    // Confirmado na mao pela equipe: mantem o horario, so solta do pacote.
    const liberar = ag.status === 'PENDING';
    await prisma.agendamento.updateMany({ where: { id: ag.id, pacoteClienteId: pacote.id }, data: { pacoteClienteId: null, ...(liberar ? { status: 'CANCELED' } : {}) } });
    if (!liberar) continue;
    liberados += 1;
    await prisma.historicoAgendamento.create({
      data: { agendamentoId: ag.id, acao: 'STATUS_MUDADO', usuarioNome: 'Sistema', origem: 'PACOTE', alteracoes: { status: { de: ag.status, para: 'CANCELED' }, motivo: 'Pacote não pago no prazo' } },
    }).catch(() => {});
    await require('../utils/notificacoes').criarNotificacao(prisma, {
      clienteId: ag.clienteId, tipo: 'GENERICA', titulo: 'Pacote não pago: horário liberado',
      mensagem: `${ag.nomeCliente} não pagou o pacote a tempo. O horário de ${diaHoraTexto(ag.data)} voltou pra agenda.`,
      link: '/app/agenda', dados: { agendamentoId: ag.id },
    }).catch(() => {});
    if (ag.telefoneCliente) {
      await enviarWhats({
        clienteId: ag.clienteId, para: ag.telefoneCliente, tipo: 'conversa',
        texto: `Oi, ${primeiroNome(ag.nomeCliente)}! O pacote não foi pago a tempo, então o horário de ${diaHoraTexto(ag.data)} voltou pra agenda. Se ainda quiser, é só marcar de novo.`,
      });
    }
    await require('./encaixe').registrarVaga(ag, { agora }).catch(() => {});
  }
  return { liberados };
}

/** Compra sem horario que ninguem pagou em 24 h vira EXPIRADO (rotina de hora em hora). */
async function limparComprasAbandonadas(agora = new Date()) {
  const r = await prisma.pacoteCliente.updateMany({
    where: { status: AGUARDANDO, criadoEm: { lt: new Date(agora.getTime() - PRAZO_COMPRA_MS) } },
    data: { status: EXPIRADO },
  });
  return { expiradas: r.count };
}

module.exports = {
  AGUARDANDO, EXPIRADO, PRAZO_COMPRA_MS, PRAZO_COM_HORARIO_MS,
  paraVitrine, situacaoDaCompra, prazoDaCompra, modoPagamento, pedirNaLoja, MODOS,
  vitrine, comprar, compraPorId, compraPendentePorId, compraParaTela, gerarPix, meusPacotes,
  expirarHorariosReservados, limparComprasAbandonadas,
};
