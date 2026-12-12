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
// Com horario reservado o prazo e o mesmo (24 h), mas nunca passa do horario.
const PRAZO_COM_HORARIO_MS = PRAZO_COMPRA_MS;
// Compra paga pelo site: a cliente cancela sozinha (com devolucao) ate 24 h
// depois do pagamento; depois disso, so falando com o estabelecimento.
const PRAZO_CANCELAR_MS = 24 * 3600 * 1000;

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
 * Ate quando da pra pagar a compra: 24 h, e nunca depois do horario
 * reservado (quando ha um). PURA.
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

/**
 * Cobrancas ainda abertas da compra: cancela no provedor (pra nao poderem mais
 * ser pagas) e aqui. No provedor e melhor esforco: se falhar, um pagamento
 * atrasado ainda e tratado pelo gancho (pacotes.parcelaPaga).
 */
async function cancelarCobrancasAbertas(clienteId, pacoteId) {
  const abertas = await prisma.cobranca.findMany({
    where: { clienteId, origem: 'PACOTE', refId: pacoteId, status: 'PENDENTE' },
    select: { id: true, provedor: true, provedorCobrancaId: true, metodo: true },
  });
  if (!abertas.length) return { canceladas: 0, noProvedor: 0 };
  let tenant = null;
  try { tenant = await require('../services/pagamentoService').provedorDoTenant(clienteId); } catch { tenant = null; }
  let noProvedor = 0;
  for (const c of abertas) {
    if (tenant && c.provedorCobrancaId && tenant.config.provedor === c.provedor) {
      try {
        const r = await tenant.psp.cancelarCobranca(c.provedorCobrancaId, { metodo: c.metodo });
        if (r?.cancelada) noProvedor += 1;
      } catch (e) {
        console.error('[pacotes/publico] cancelar cobranca no provedor', c.id, e?.message);
      }
    }
    await prisma.cobranca.updateMany({ where: { id: c.id, status: 'PENDENTE' }, data: { status: 'CANCELADO' } });
  }
  return { canceladas: abertas.length, noProvedor };
}

/** Por que a cliente NAO pode cancelar a compra pelo site (null = pode). PURA. */
function motivoNaoCancela(pacote, cobrancaPaga, agora = new Date()) {
  if (!pacote || pacote.status !== 'ATIVO') return 'Esse pacote não está ativo.';
  if (!cobrancaPaga?.pagoEm) return 'Esse pacote foi pago na loja. Para cancelar, fale com o estabelecimento.';
  if ((pacote.sessoesUsadas || 0) > 0) return 'Você já usou uma sessão desse pacote. Para cancelar, fale com o estabelecimento.';
  if (agora.getTime() - new Date(cobrancaPaga.pagoEm).getTime() > PRAZO_CANCELAR_MS) return 'O prazo de 24 horas para cancelar pelo site já passou. Fale com o estabelecimento.';
  return null;
}

/** Cobranca paga de cada pacote (a mais antiga), por id do pacote. */
async function cobrancasPagasPor(pacoteIds) {
  if (!pacoteIds.length) return new Map();
  const lista = await prisma.cobranca.findMany({
    where: { origem: 'PACOTE', refId: { in: pacoteIds }, status: 'PAGO' },
    orderBy: [{ pagoEm: 'asc' }, { criadoEm: 'asc' }],
  });
  const mapa = new Map();
  for (const c of lista) if (!mapa.has(c.refId)) mapa.set(c.refId, c);
  return mapa;
}

/**
 * A cliente cancela a compra paga pelo site (ate 24 h do pagamento, sem
 * sessao usada): o valor volta pelo provedor, o pacote e cancelado e os
 * horarios marcados com ele voltam pra agenda. Se a devolucao falhar, nada muda.
 */
async function cancelarCompraPaga({ leads, id, agora = new Date() }) {
  const valido = typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);
  const pacote = valido && leads.length
    ? await prisma.pacoteCliente.findFirst({ where: { id, leadId: { in: leads.map((l) => l.id) } }, include: { modelo: { select: { nome: true } } } })
    : null;
  if (!pacote) throw falha(404, 'Pacote não encontrado.');
  const paga = (await cobrancasPagasPor([pacote.id])).get(pacote.id) || null;
  const motivo = motivoNaoCancela(pacote, paga, agora);
  if (motivo) throw falha(409, motivo, 'NAO_CANCELA');
  const semDevolucao = () => falha(409, 'Não foi possível devolver o pagamento pelo site agora. Fale com o estabelecimento.', 'SEM_DEVOLUCAO');
  let tenant;
  try { tenant = await require('../services/pagamentoService').provedorDoTenant(pacote.clienteId); } catch { throw semDevolucao(); }
  if (!paga.provedorCobrancaId || tenant.config.provedor !== paga.provedor) throw semDevolucao();

  // Trava: so um pedido de cancelamento passa daqui.
  const travou = await prisma.pacoteCliente.updateMany({ where: { id: pacote.id, status: 'ATIVO', sessoesUsadas: 0 }, data: { status: 'CANCELADO' } });
  if (travou.count === 0) throw falha(409, 'Esse pacote não pode mais ser cancelado pelo site.', 'NAO_CANCELA');
  try {
    await tenant.psp.estornar(paga.provedorCobrancaId);
  } catch (e) {
    console.error('[pacotes/publico] devolucao', pacote.id, e?.message);
    await prisma.pacoteCliente.updateMany({ where: { id: pacote.id, status: 'CANCELADO' }, data: { status: 'ATIVO' } });
    throw semDevolucao();
  }
  // Direto no banco (sem o aviso generico de estorno): o aviso certo vai abaixo.
  await prisma.cobranca.updateMany({ where: { id: paga.id, status: 'PAGO' }, data: { status: 'ESTORNADO' } });
  await prisma.lancamentoFinanceiro.updateMany({
    where: { clienteId: pacote.clienteId, leadId: pacote.leadId, tipo: 'RECEITA', status: 'PAGO', descricao: { endsWith: `Pix ${paga.id.slice(0, 8)}` } },
    data: { status: 'CANCELADO' },
  }).catch((e) => console.error('[pacotes/publico] lancamento', e?.message));

  const horarios = await prisma.agendamento.findMany({ where: { clienteId: pacote.clienteId, pacoteClienteId: pacote.id, status: { in: ['PENDING', 'CONFIRMED'] }, data: { gte: agora } } });
  for (const ag of horarios) {
    const mudou = await prisma.agendamento.updateMany({ where: { id: ag.id, status: ag.status }, data: { status: 'CANCELED' } });
    if (mudou.count === 0) continue;
    await prisma.historicoAgendamento.create({
      data: { agendamentoId: ag.id, acao: 'STATUS_MUDADO', usuarioNome: 'Cliente', origem: 'PACOTE', alteracoes: { status: { de: ag.status, para: 'CANCELED' }, motivo: 'Compra do pacote cancelada pela cliente' } },
    }).catch(() => {});
    await require('./eventosAgenda').aoLiberarHorario(ag);
  }
  const { brl } = require('./utilAgenda');
  const lead = leads.find((l) => l.id === pacote.leadId);
  await require('../utils/notificacoes').criarNotificacao(prisma, {
    clienteId: pacote.clienteId, tipo: 'GENERICA', titulo: 'Compra de pacote cancelada pela cliente',
    mensagem: `${lead?.nome || 'A cliente'} cancelou o pacote ${pacote.modelo.nome} dentro das 24 h. ${brl(paga.valor)} foram devolvidos${horarios.length ? ` e ${horarios.length} horário(s) voltaram pra agenda` : ''}.`,
    link: '/app/pacotes', dados: { pacoteClienteId: pacote.id },
  }).catch(() => {});
  return { ok: true, valor: paga.valor, horariosLiberados: horarios.length };
}

/**
 * Segundo pagamento da MESMA compra (pagou o Pix e o cartao): devolve sozinho.
 * Se o provedor recusar, o dono e avisado pra devolver na mao.
 */
async function devolverDuplicado(cobranca, pacote) {
  const { brl } = require('./utilAgenda');
  let devolveu = false;
  try {
    const tenant = await require('../services/pagamentoService').provedorDoTenant(cobranca.clienteId);
    if (cobranca.provedorCobrancaId && tenant.config.provedor === cobranca.provedor) {
      await tenant.psp.estornar(cobranca.provedorCobrancaId);
      devolveu = true;
    }
  } catch (e) {
    console.error('[pacotes/publico] devolver duplicado', cobranca.id, e?.message);
  }
  if (devolveu) await prisma.cobranca.updateMany({ where: { id: cobranca.id, status: 'PAGO' }, data: { status: 'ESTORNADO' } });
  await require('../utils/notificacoes').criarNotificacao(prisma, {
    clienteId: cobranca.clienteId, tipo: 'GENERICA',
    titulo: devolveu ? 'Pagamento em dobro devolvido' : 'Pagamento em dobro: devolva o valor',
    mensagem: devolveu
      ? `O pacote ${pacote.modelo?.nome || ''} foi pago duas vezes. O segundo pagamento (${brl(cobranca.valor)}) foi devolvido automaticamente.`
      : `O pacote ${pacote.modelo?.nome || ''} foi pago duas vezes e a devolução automática de ${brl(cobranca.valor)} não funcionou. Devolva esse valor pelo painel do seu provedor de pagamento.`,
    link: '/app/pagamentos', dados: { pacoteClienteId: pacote.id, cobrancaId: cobranca.id },
  }).catch(() => {});
  return { devolveu };
}

/** Pacotes da cliente em todos os negocios (Minha conta). */
async function meusPacotes(leads, nomeDe, linkAgenda) {
  if (!leads.length) return [];
  const lista = await prisma.pacoteCliente.findMany({
    where: { leadId: { in: leads.map((l) => l.id) }, status: { in: ['ATIVO', 'ACABOU', 'VENCIDO'] } },
    include: { modelo: { select: { nome: true, servico: true } } }, orderBy: { validoAte: 'asc' }, take: 40,
  });
  const reservados = await pacotes.reservadosPorPacote(lista.map((p) => p.id));
  const pagas = await cobrancasPagasPor(lista.map((p) => p.id)).catch(() => new Map());
  const agora = new Date();
  const pendentes = await comprasPendentes(leads, nomeDe, linkAgenda, agora).catch((e) => { console.error('[pacotes/publico] pendentes', e?.message); return []; });
  const prontos = lista
    .map((p) => {
      const situacao = pacotes.situacaoPacote(p, agora);
      const saldo = pacotes.saldoPacote(p);
      const marcadas = reservados.get(p.id) || 0;
      const paga = pagas.get(p.id);
      return {
        id: p.id,
        // Ate quando da pra cancelar pelo site (null = so com o estabelecimento).
        cancelaAte: !motivoNaoCancela(p, paga, agora) ? new Date(new Date(paga.pagoEm).getTime() + PRAZO_CANCELAR_MS) : null,
        lugar: nomeDe(p.clienteId), nome: p.modelo.nome, servico: p.modelo.servico,
        sessoesTotal: p.sessoesTotal, sessoesUsadas: p.sessoesUsadas, saldo, marcadas, livres: Math.max(0, saldo - marcadas),
        validoAte: p.validoAte, situacao, link: situacao === 'ATIVO' ? linkAgenda(p.clienteId) : null,
      };
    })
    // Ativos primeiro; encerrados so os dos ultimos 60 dias.
    .filter((p) => p.situacao === 'ATIVO' || agora.getTime() - new Date(p.validoAte).getTime() < 60 * 24 * 3600 * 1000 || p.situacao === 'ACABOU')
    .sort((a, b) => (a.situacao === 'ATIVO' ? 0 : 1) - (b.situacao === 'ATIVO' ? 0 : 1))
    .slice(0, 20);
  return [...pendentes, ...prontos];
}

/**
 * Compras ainda esperando pagamento (dentro do prazo), com o link pra voltar
 * a tela de pagamento: quem fechou a pagina consegue pagar depois.
 */
async function comprasPendentes(leads, nomeDe, linkAgenda, agora = new Date()) {
  const abertas = await prisma.pacoteCliente.findMany({
    where: { leadId: { in: leads.map((l) => l.id) }, status: AGUARDANDO },
    include: { modelo: { select: { nome: true, servico: true } } }, orderBy: { criadoEm: 'desc' }, take: 10,
  });
  const saida = [];
  for (const p of abertas) {
    const horario = await horarioDaCompra(p);
    if (situacaoDaCompra(p, agora, horario?.data) !== 'PENDENTE') continue;
    const link = linkAgenda(p.clienteId);
    saida.push({
      id: p.id, situacao: 'PENDENTE', lugar: nomeDe(p.clienteId), nome: p.modelo.nome, servico: p.modelo.servico,
      sessoesTotal: p.sessoesTotal, sessoesUsadas: 0, saldo: p.sessoesTotal, marcadas: 0, livres: 0,
      valor: p.valor, pagarAte: prazoDaCompra(p, horario?.data), horario: horario ? horario.data : null,
      pagarLink: link ? `${link}?compra=${p.id}` : null, validoAte: p.validoAte, cancelaAte: null, link: null,
    });
  }
  return saida;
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
    await cancelarCobrancasAbertas(pacote.clienteId, pacote.id).catch((e) => console.error('[pacotes/publico] cobrancas', e?.message));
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

/**
 * Compra que ninguem pagou em 24 h: vira EXPIRADO e as cobrancas abertas sao
 * canceladas (no provedor tambem). Rotina de hora em hora.
 */
async function limparComprasAbandonadas(agora = new Date()) {
  const vencidas = await prisma.pacoteCliente.findMany({
    where: { status: AGUARDANDO, criadoEm: { lt: new Date(agora.getTime() - PRAZO_COMPRA_MS) } },
    select: { id: true, clienteId: true }, take: 200,
  });
  let expiradas = 0;
  for (const p of vencidas) {
    const mudou = await prisma.pacoteCliente.updateMany({ where: { id: p.id, status: AGUARDANDO }, data: { status: EXPIRADO } });
    if (mudou.count === 0) continue;
    expiradas += 1;
    await cancelarCobrancasAbertas(p.clienteId, p.id).catch((e) => console.error('[pacotes/publico] cobrancas', e?.message));
  }
  return { expiradas };
}

module.exports = {
  AGUARDANDO, EXPIRADO, PRAZO_COMPRA_MS, PRAZO_COM_HORARIO_MS,
  paraVitrine, situacaoDaCompra, prazoDaCompra, modoPagamento, pedirNaLoja, MODOS,
  vitrine, comprar, compraPorId, compraPendentePorId, compraParaTela, gerarPix, meusPacotes,
  expirarHorariosReservados, limparComprasAbandonadas,
  PRAZO_CANCELAR_MS, motivoNaoCancela, cancelarCobrancasAbertas, cancelarCompraPaga, devolverDuplicado,
};
