// =====================================================================
// ROTAS PUBLICAS (sem login) — quem chama e o cliente final.
// =====================================================================
//   GET  /publico/planos                          -> planos e precos (landing)
//   GET  /publico/agenda/:slug                    -> negocio + servicos + profissionais
//   GET  /publico/agenda/:slug/horarios           -> ?especialistaId&variacaoId&data=YYYY-MM-DD
//   GET  /publico/agenda/:slug/dias               -> ?especialistaId&variacaoId -> 14 dias livre/poucos/lotado/fechado
//   (especialistaId=qualquer: junta os horarios de todos que fazem o servico)
//   POST /publico/agenda/:slug/agendamentos       -> agenda (nome, telefone, horario)
//   GET  /publico/confirmacao/:token              -> resumo do horario
//   POST /publico/confirmacao/:token              -> { acao: CONFIRMAR | REMARCAR }
//
// Seguranca:
//   - nunca le o cookie de sessao (por isso isento de CSRF no middleware);
//   - so expoe nome do negocio, servicos ativos, primeiro nome do profissional
//     e horarios livres — nada de cliente, valor de caixa ou contato;
//   - token de confirmacao aleatorio (18 bytes), sem enumerar;
//   - limite de requisicoes proprio, mais apertado que o geral.
// =====================================================================

const express = require('express');
const rateLimit = require('express-rate-limit');
const { chaveDoIp } = require('../seguranca/ipCliente');
const prisma = require('../prisma');
const { planosPublicos } = require('../planos/catalogo');
const { resumoDosDias } = require('../services/agendaSlots');
const { aplicarResposta } = require('../agenda/respostaLembrete');
const sinal = require('../agenda/sinal');
const encaixe = require('../agenda/encaixe');
const { partesBRT, mesmoTelefone } = require('../agenda/utilAgenda');

const roteador = express.Router();

const limitadorLeitura = rateLimit({ keyGenerator: chaveDoIp, windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });
const limitadorEscrita = rateLimit({
  keyGenerator: chaveDoIp,
  windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  message: { erro: 'Muitas tentativas. Tente de novo mais tarde.' },
});

const ap = require('../agenda/agendamentoPublico');
const { aparenciaPublica } = require('../conta/aparencia');
const { DIAS_MAX_ANTECEDENCIA, DURACAO_PADRAO_MIN, QUALQUER, lerDia, validarCombinacao } = ap;
const negocioComAgendaOnline = ap.negocioPorSlug;

// Conta do cliente final (entrar com codigo pelo WhatsApp, Minha conta).
roteador.use('/conta', require('./contaCliente.routes'));

roteador.get('/planos', limitadorLeitura, (req, res) => {
  res.json({ planos: planosPublicos(), diasDeTeste: require('../planos/catalogo').DIAS_DE_TRIAL });
});

// ---------------------------------------------------------------------
// Agendamento pelo link (regras em agenda/agendamentoPublico.js, as mesmas
// que a IA do WhatsApp usa pra marcar)
// ---------------------------------------------------------------------

const indisponivel = (res) => res.status(404).json({ erro: 'Agenda online indisponível para este endereço.', codigo: 'AGENDA_INDISPONIVEL' });

roteador.get('/agenda/:slug', limitadorLeitura, async (req, res) => {
  try {
    const cliente = await negocioComAgendaOnline(req.params.slug);
    if (!cliente) return indisponivel(res);
    res.json({
      negocio: { nome: cliente.brandNome || cliente.nome, logo: cliente.brandLogo || null },
      aparencia: aparenciaPublica('agenda', (await prisma.cliente.findUnique({ where: { id: cliente.id }, select: { aparenciaAgenda: true } }))?.aparenciaAgenda),
      servicos: await ap.servicosDoNegocio(cliente.id),
      pacotes: await require('../agenda/pacotesPublico').vitrine(cliente).catch(() => []),
      pacotePagamento: require('../agenda/pacotesPublico').modoPagamento(cliente),
    });
  } catch (e) {
    console.error('[publico/agenda]', e);
    res.status(500).json({ erro: 'Erro ao carregar a agenda.' });
  }
});

roteador.get('/agenda/:slug/horarios', limitadorLeitura, async (req, res) => {
  try {
    const cliente = await negocioComAgendaOnline(req.params.slug);
    if (!cliente) return indisponivel(res);
    const { especialistaId, variacaoId, data } = req.query;
    const dia = lerDia(data);
    if (!dia) return res.status(422).json({ erro: `Escolha um dia entre hoje e os próximos ${DIAS_MAX_ANTECEDENCIA} dias.`, campos: ['data'] });
    const combo = await validarCombinacao(cliente.id, especialistaId, variacaoId);
    if (!combo) return res.status(422).json({ erro: 'Serviço ou profissional inválido.', campos: ['variacaoId', 'especialistaId'] });
    res.json({ horarios: await ap.horariosLivres({ clienteId: cliente.id, combo, dia }) });
  } catch (e) {
    console.error('[publico/horarios]', e);
    res.status(500).json({ erro: 'Erro ao carregar os horários.' });
  }
});

const DIAS_NA_FAIXA = 14;

roteador.get('/agenda/:slug/dias', limitadorLeitura, async (req, res) => {
  try {
    const cliente = await negocioComAgendaOnline(req.params.slug);
    if (!cliente) return indisponivel(res);
    const { especialistaId, variacaoId } = req.query;
    const combo = await validarCombinacao(cliente.id, especialistaId, variacaoId);
    if (!combo) return res.status(422).json({ erro: 'Serviço ou profissional inválido.', campos: ['variacaoId', 'especialistaId'] });
    const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
    const dias = Array.from({ length: DIAS_NA_FAIXA }, (_, i) => new Date(hoje.getTime() + i * 86400000));
    const resumo = await resumoDosDias({
      clienteId: cliente.id, especialistaIds: combo.especialistaIds, dias,
      duracao: combo.variacao.duracaoMin || DURACAO_PADRAO_MIN,
    });
    // So o status de cada dia: nada de quem marcou.
    res.json({ dias: resumo.map((d) => ({ dia: d.dia, status: d.status, livres: d.livres })) });
  } catch (e) {
    console.error('[publico/dias]', e);
    res.status(500).json({ erro: 'Erro ao carregar os dias.' });
  }
});

// Presente de campanha pelo codigo do link (?p=CODIGO).
roteador.get('/agenda/:slug/presente/:codigo', limitadorLeitura, async (req, res) => {
  try {
    const cliente = await negocioComAgendaOnline(req.params.slug);
    if (!cliente) return indisponivel(res);
    return res.json(await require('../services/campanhaPresente').consultarPresente(cliente.id, req.params.codigo));
  } catch (e) {
    console.error('[publico/agenda/presente]', e?.message);
    return res.status(500).json({ erro: 'Não deu pra ver o presente agora.' });
  }
});

// Presentes do cliente logado nesta agenda (sem o link).
roteador.get('/agenda/:slug/meus-presentes', limitadorLeitura, async (req, res) => {
  try {
    const sessao = await require('../clientesFinais/conta').lerSessaoConferida(req);
    if (!sessao) return res.json({ presentes: [] });
    const cliente = await negocioComAgendaOnline(req.params.slug);
    if (!cliente) return indisponivel(res);
    return res.json({ presentes: await require('../services/campanhaPresente').presentesDoTelefone(cliente.id, sessao.telefone) });
  } catch (e) {
    console.error('[publico/agenda/meus-presentes]', e?.message);
    return res.json({ presentes: [] });
  }
});

roteador.post('/agenda/:slug/agendamentos', limitadorEscrita, async (req, res) => {
  try {
    const cliente = await negocioComAgendaOnline(req.params.slug);
    if (!cliente) return indisponivel(res);
    const { variacaoId, inicio, nome, telefone, especialistaId, presente } = req.body || {};
    const cpfCnpj = typeof req.body?.cpfCnpj === 'string' ? req.body.cpfCnpj : null;
    const pacoteModeloId = typeof req.body?.pacoteModeloId === 'string' ? req.body.pacoteModeloId : null;
    // Agendar pelo link exige a conta (codigo pelo WhatsApp): o negocio
    // capta o cliente com numero confirmado, aniversario e e-mail. O
    // telefone do agendamento e sempre o verificado, nunca o digitado.
    const contaCliente = require('../clientesFinais/conta');
    const sessao = await contaCliente.lerSessaoConferida(req);
    if (!sessao) return res.status(401).json({ erro: 'Entre com seu WhatsApp pra agendar.', codigo: 'SEM_SESSAO' });
    const r = await ap.criarAgendamento({ cliente, variacaoId, especialistaId, inicio, nome, telefone: sessao.telefone || telefone, origem: 'LINK_PUBLICO', presente, telefoneVerificado: sessao.telefone, pacoteModeloId, sessao, pacoteNaLoja: req.body?.pacoteNaLoja === true, cpfCnpj, sinalObrigatorio: true });
    contaCliente.completarCadastrosDaSessao(sessao).catch(() => {});
    const sinalPublico = r.sinal ? await sinalParaTela({ ...r.sinal, qrCode: r.sinal.qrCode }, r.sinal.qrCodeBase64) : null;
    const { leadId: _l, clienteId: _c, tokenConfirmacao: _t, nomeCliente: _n, telefoneCliente: _f, ...publicoAg } = r.agendamento; // eslint-disable-line no-unused-vars
    res.status(201).json({
      agendamento: publicoAg,
      pacote: r.pacote,
      compraPacote: r.compraPacote || null,
      pedidoPacote: r.pedidoPacote || null,
      sinal: sinalPublico,
      mensagem: r.compraPacote
        ? 'Pague o pacote para garantir o horário. A confirmação chega aqui e no seu WhatsApp.'
        : r.pedidoPacote && !sinalPublico
        ? `Avisamos a equipe que você quer o pacote de ${r.pedidoPacote.sessoes} sessões. O pagamento é feito na loja, no dia do atendimento.`
        : sinalPublico
        ? 'Pague o sinal por Pix para garantir o horário. A confirmação chega aqui e no seu WhatsApp.'
        : 'Você vai receber um lembrete no WhatsApp antes do atendimento.',
    });
  } catch (e) {
    if (e?.codigo === 'HORARIO_OCUPADO') return res.status(409).json({ erro: 'Esse horário acabou de ser ocupado. Escolha outro.', codigo: 'HORARIO_OCUPADO' });
    if (e?.status === 422) return res.status(422).json({ erro: e.message, campos: e.campos, codigo: e.codigo });
    if (e?.codigo === 'SINAL_INDISPONIVEL') return res.status(503).json({ erro: e.message, codigo: e.codigo });
    if (e?.status === 404 || (e?.status === 409 && e?.codigo)) return res.status(409).json({ erro: e.message, codigo: e.codigo || 'PACOTE_INDISPONIVEL' });
    console.error('[publico/agendar]', e);
    res.status(500).json({ erro: 'Erro ao agendar. Tente de novo.' });
  }
});

// ---------------------------------------------------------------------
// Sinal por Pix (fase 2): a cliente acompanha o pagamento na mesma pagina
// ---------------------------------------------------------------------

async function sinalParaTela({ valor, status, expiraEm, qrCode, token }, base64 = null) {
  // O QR sai do proprio copia-e-cola (o mesmo codigo que a cliente copia);
  // a imagem do PSP so entra se nao houver o texto.
  let qrImagem = null;
  if (qrCode) {
    try { qrImagem = await require('qrcode').toDataURL(qrCode, { margin: 1, width: 240 }); } catch { qrImagem = null; }
  }
  if (!qrImagem && base64) qrImagem = `data:image/png;base64,${base64}`;
  return { valor, status, expiraEm, qrCode: qrCode || null, qrImagem, token };
}

// Sinal no cartao: o corpo traz so o token do banco; o valor sai do agendamento.
const limitadorCartao = rateLimit({ keyGenerator: chaveDoIp, windowMs: 15 * 60 * 1000, max: 6, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas tentativas. Espere alguns minutos ou pague com Pix.' } });

async function sinalParaPagar(slug, token) {
  const cliente = await negocioComAgendaOnline(slug);
  if (!cliente || typeof token !== 'string' || !/^[A-Za-z0-9_-]{10,64}$/.test(token)) return null;
  const ag = await prisma.agendamento.findFirst({
    where: { tokenConfirmacao: token, clienteId: cliente.id },
    select: { id: true, clienteId: true, sinalValor: true, sinalStatus: true, sinalExpiraEm: true, nomeCliente: true, telefoneCliente: true, servico: true, leadId: true },
  });
  if (!ag || ag.sinalStatus !== 'PENDENTE') return null;
  if (ag.sinalExpiraEm && new Date(ag.sinalExpiraEm).getTime() < Date.now()) return null;
  return ag;
}

function responderCartao(res, e, onde) {
  if (e?.status && e.status < 500) return res.status(e.status).json({ erro: e.message, codigo: e.codigo });
  if (e?.status === 502) return res.status(502).json({ erro: e.message });
  console.error(`[publico/${onde}]`, e?.message);
  return res.status(500).json({ erro: 'Não deu pra processar o pagamento. Tente de novo.' });
}

roteador.post('/agenda/:slug/sinal/:token/cartao', limitadorCartao, async (req, res) => {
  try {
    const ag = await sinalParaPagar(req.params.slug, req.params.token);
    if (!ag) return res.status(409).json({ erro: 'Esse sinal não está esperando pagamento.' });
    const r = await require('../services/pagamentoCartao').cobrarCartao({
      clienteId: ag.clienteId, origem: 'AGENDAMENTO', refId: ag.id, valor: ag.sinalValor,
      descricao: `Sinal · ${ag.servico || 'horário'}`, corpo: req.body || {}, pagadorBase: { nome: ag.nomeCliente },
    });
    return res.json(r);
  } catch (e) {
    return responderCartao(res, e, 'sinal-cartao');
  }
});

roteador.post('/agenda/:slug/sinal/:token/cartao-link', limitadorCartao, async (req, res) => {
  try {
    const ag = await sinalParaPagar(req.params.slug, req.params.token);
    if (!ag) return res.status(409).json({ erro: 'Esse sinal não está esperando pagamento.' });
    const r = await require('../services/pagamentoCartao').linkCartao({
      clienteId: ag.clienteId, origem: 'AGENDAMENTO', refId: ag.id, valor: ag.sinalValor,
      descricao: `Sinal · ${ag.servico || 'horário'}`, pagador: { nome: ag.nomeCliente, telefone: ag.telefoneCliente }, leadId: ag.leadId,
    });
    return res.json(r);
  } catch (e) {
    return responderCartao(res, e, 'sinal-cartao-link');
  }
});

roteador.get('/agenda/:slug/sinal/:token', limitadorLeitura, async (req, res) => {
  try {
    const cliente = await negocioComAgendaOnline(req.params.slug);
    if (!cliente) return indisponivel(res);
    const token = req.params.token;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{10,64}$/.test(token)) return res.status(404).json({ erro: 'Link inválido.' });
    const ag = await prisma.agendamento.findFirst({
      where: { tokenConfirmacao: token, clienteId: cliente.id },
      select: { status: true, sinalValor: true, sinalStatus: true, sinalExpiraEm: true, sinalCobrancaId: true, preco: true },
    });
    if (!ag || !ag.sinalStatus) return res.status(404).json({ erro: 'Link inválido.' });
    const cob = ag.sinalCobrancaId
      ? await prisma.cobranca.findFirst({ where: { id: ag.sinalCobrancaId, clienteId: cliente.id }, select: { qrCode: true } })
      : null;
    const tela = await sinalParaTela({
      valor: ag.sinalValor, status: ag.sinalStatus, expiraEm: ag.sinalExpiraEm,
      qrCode: ag.sinalStatus === 'PENDENTE' ? cob?.qrCode : null, token,
    });
    const cartao = ag.sinalStatus === 'PENDENTE' ? await require('../services/pagamentoCartao').opcoesCartao(cliente.id).catch(() => null) : null;
    res.json({ ...tela, cartao, horarioStatus: ag.status, restante: sinal.valorAposSinal({ preco: ag.preco, sinalValor: ag.sinalValor, sinalStatus: ag.sinalStatus }) });
  } catch (e) {
    console.error('[publico/sinal]', e);
    res.status(500).json({ erro: 'Erro ao consultar o pagamento.' });
  }
});

// ---------------------------------------------------------------------
// Pacotes: a cliente compra pelo link e paga na propria pagina. O pacote so
// fica utilizavel depois de pago (agenda/pacotesPublico.js).
// ---------------------------------------------------------------------

const pacotesPublico = require('../agenda/pacotesPublico');

function responderPacote(res, e, onde) {
  if (e?.status && e.status < 500) return res.status(e.status).json({ erro: e.message, codigo: e.codigo, campos: e.campos });
  console.error(`[publico/${onde}]`, e?.message);
  return res.status(500).json({ erro: 'Não deu pra concluir agora. Tente de novo.' });
}

roteador.post('/agenda/:slug/pacotes/:modeloId/comprar', limitadorEscrita, async (req, res) => {
  try {
    const cliente = await negocioComAgendaOnline(req.params.slug);
    if (!cliente) return indisponivel(res);
    const sessao = await require('../clientesFinais/conta').lerSessaoConferida(req);
    if (!sessao) return res.status(401).json({ erro: 'Entre com seu WhatsApp pra comprar o pacote.', codigo: 'SEM_SESSAO' });
    const cpfCnpj = typeof req.body?.cpfCnpj === 'string' ? req.body.cpfCnpj : null;
    return res.status(201).json(await pacotesPublico.comprar({ cliente, modeloId: req.params.modeloId, sessao, cpfCnpj }));
  } catch (e) {
    return responderPacote(res, e, 'pacote-comprar');
  }
});

/** Compra pendente (id que so quem comprou conhece) ou null. */
async function compraPendente(slug, id) {
  const cliente = await negocioComAgendaOnline(slug);
  return cliente ? pacotesPublico.compraPendentePorId(cliente, id) : null;
}

roteador.get('/agenda/:slug/pacote-compra/:id', limitadorLeitura, async (req, res) => {
  try {
    const cliente = await negocioComAgendaOnline(req.params.slug);
    if (!cliente) return indisponivel(res);
    const pacote = await pacotesPublico.compraPorId(cliente, req.params.id);
    if (!pacote) return res.status(404).json({ erro: 'Compra não encontrada.' });
    return res.json(await pacotesPublico.compraParaTela(pacote, pacote.modelo.nome));
  } catch (e) {
    return responderPacote(res, e, 'pacote-compra');
  }
});

roteador.post('/agenda/:slug/pacote-compra/:id/pix', limitadorCartao, async (req, res) => {
  try {
    const pacote = await compraPendente(req.params.slug, req.params.id);
    if (!pacote) return res.status(409).json({ erro: 'Essa compra não está esperando pagamento.' });
    const lead = await prisma.lead.findFirst({ where: { id: pacote.leadId, clienteId: pacote.clienteId }, select: { nome: true, telefone: true } });
    const cpfCnpj = typeof req.body?.cpfCnpj === 'string' ? req.body.cpfCnpj : null;
    const pix = await pacotesPublico.gerarPix(pacote, pacote.modelo, lead, cpfCnpj, pacote.prazo);
    if (pix.pedeCpf) return res.status(422).json({ erro: pix.erro || 'Informe o CPF ou CNPJ de quem paga.', campos: ['cpfCnpj'], codigo: 'PEDE_CPF' });
    if (!pix.ok) return res.status(409).json({ erro: 'O Pix não está disponível agora. Tente de novo em instantes ou pague com cartão.', codigo: 'PIX_INDISPONIVEL' });
    return res.json(await pacotesPublico.compraParaTela(pacote, pacote.modelo.nome));
  } catch (e) {
    return responderPacote(res, e, 'pacote-pix');
  }
});

roteador.post('/agenda/:slug/pacote-compra/:id/cartao', limitadorCartao, async (req, res) => {
  try {
    const pacote = await compraPendente(req.params.slug, req.params.id);
    if (!pacote) return res.status(409).json({ erro: 'Essa compra não está esperando pagamento.' });
    const lead = await prisma.lead.findFirst({ where: { id: pacote.leadId, clienteId: pacote.clienteId }, select: { nome: true } });
    const r = await require('../services/pagamentoCartao').cobrarCartao({
      clienteId: pacote.clienteId, origem: 'PACOTE', refId: pacote.id, valor: pacote.valor,
      descricao: `Pacote ${pacote.modelo.nome}`, corpo: req.body || {}, pagadorBase: { nome: lead?.nome },
    });
    return res.json(r);
  } catch (e) {
    return responderCartao(res, e, 'pacote-cartao');
  }
});

roteador.post('/agenda/:slug/pacote-compra/:id/cartao-link', limitadorCartao, async (req, res) => {
  try {
    const pacote = await compraPendente(req.params.slug, req.params.id);
    if (!pacote) return res.status(409).json({ erro: 'Essa compra não está esperando pagamento.' });
    const lead = await prisma.lead.findFirst({ where: { id: pacote.leadId, clienteId: pacote.clienteId }, select: { nome: true, telefone: true } });
    const r = await require('../services/pagamentoCartao').linkCartao({
      clienteId: pacote.clienteId, origem: 'PACOTE', refId: pacote.id, valor: pacote.valor,
      descricao: `Pacote ${pacote.modelo.nome}`, pagador: { nome: lead?.nome, telefone: lead?.telefone }, leadId: pacote.leadId,
    });
    return res.json(r);
  } catch (e) {
    return responderCartao(res, e, 'pacote-cartao-link');
  }
});

// ---------------------------------------------------------------------
// "Me avise se vagar" (fase 2): entra na fila de encaixe pelo link
// ---------------------------------------------------------------------

const limitadorFila = rateLimit({
  keyGenerator: chaveDoIp,
  windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  message: { erro: 'Muitas tentativas. Tente de novo mais tarde.' },
});

roteador.post('/agenda/:slug/fila', limitadorFila, async (req, res) => {
  try {
    const cliente = await negocioComAgendaOnline(req.params.slug);
    if (!cliente) return indisponivel(res);
    const { variacaoId, dia, soEsseDia, nome, telefone } = req.body || {};
    // 'qualquer' na fila = sem preferencia de profissional.
    const especialistaId = req.body?.especialistaId === QUALQUER ? null : req.body?.especialistaId;

    const variacao = typeof variacaoId === 'string'
      ? await prisma.variacaoProduto.findFirst({
        where: { id: variacaoId, produto: { clienteId: cliente.id, tipo: 'SERVICO', visibilidade: 'ATIVO' } },
        select: { produtoId: true },
      })
      : null;
    if (!variacao) return res.status(422).json({ erro: 'Escolha o serviço.', campos: ['variacaoId'] });
    if (especialistaId && !(await validarCombinacao(cliente.id, especialistaId, variacaoId))) {
      return res.status(422).json({ erro: 'Profissional inválido.', campos: ['especialistaId'] });
    }

    // Validade: so o dia escolhido, ou as proximas 2 semanas.
    const diaValido = typeof dia === 'string' && lerDia(dia) ? dia : null;
    const hoje = partesBRT(new Date()).ymd;
    const ate = soEsseDia && diaValido
      ? diaValido
      : partesBRT(new Date(Date.now() + 14 * 86400000)).ymd;
    // Com a conta aberta vale o WhatsApp confirmado, nunca o digitado. Sem
    // conta o numero e so digitado: ha um teto por negocio, pra ninguem encher
    // a fila do lojista com telefones alheios (seguranca/tetoNegocio.js).
    const sessaoFila = await require('../clientesFinais/conta').lerSessaoConferida(req);
    if (!sessaoFila) {
      const { cabeNoTeto, TETO_FILA_SEM_CONTA_HORA } = require('../seguranca/tetoNegocio');
      if (!cabeNoTeto('fila', cliente.id, TETO_FILA_SEM_CONTA_HORA)) {
        return res.status(429).json({ erro: 'Muita gente entrando na fila agora. Entre com seu WhatsApp e tente de novo.', codigo: 'SEM_SESSAO' });
      }
    }
    const r = encaixe.normalizarEntradaFila({
      nome, telefone: sessaoFila?.telefone || telefone, produtoId: variacao.produtoId, especialistaId: especialistaId || null, ate: ate < hoje ? hoje : ate,
      preferencia: soEsseDia && diaValido ? `Pelo link: só no dia ${diaValido.split('-').reverse().join('/')}` : 'Pelo link: qualquer dia nas próximas 2 semanas',
    });
    if (r.erro) return res.status(422).json({ erro: r.erro, campos: r.campos });

    const leads = await prisma.lead.findMany({ where: { clienteId: cliente.id, telefone: { not: null } }, select: { id: true, telefone: true } });
    const lead = leads.find((l) => mesmoTelefone(l.telefone, r.dados.telefone));
    try {
      await encaixe.adicionarNaFila({ clienteId: cliente.id, dados: { ...r.dados, leadId: lead?.id || null } });
    } catch (e) {
      if (e.codigo === 'JA_NA_FILA') return res.status(200).json({ ok: true, mensagem: 'Você já está na fila desse serviço. Avisamos pelo WhatsApp quando vagar.' });
      throw e;
    }
    res.status(201).json({ ok: true, mensagem: 'Pronto! Se vagar um horário, avisamos pelo WhatsApp. Quem responder primeiro fica com ele.' });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ erro: e.message });
    console.error('[publico/fila]', e);
    res.status(500).json({ erro: 'Erro ao entrar na fila. Tente de novo.' });
  }
});

// ---------------------------------------------------------------------
// Confirmacao pelo link do lembrete
// ---------------------------------------------------------------------

async function agendamentoPorToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{10,64}$/.test(token)) return null;
  return prisma.agendamento.findUnique({
    where: { tokenConfirmacao: token },
    select: {
      id: true, clienteId: true, data: true, duracao: true, status: true, servico: true,
      nomeCliente: true, telefoneCliente: true, sinalStatus: true, sinalValor: true,
      especialista: { select: { nome: true } },
      cliente: { select: { nome: true, brandNome: true, brandLogo: true } },
    },
  });
}

roteador.get('/confirmacao/:token', limitadorLeitura, async (req, res) => {
  const ag = await agendamentoPorToken(req.params.token).catch(() => null);
  if (!ag) return res.status(404).json({ erro: 'Link inválido ou expirado.' });
  res.json({
    negocio: { nome: ag.cliente.brandNome || ag.cliente.nome, logo: ag.cliente.brandLogo || null },
    agendamento: {
      data: ag.data, duracao: ag.duracao, status: ag.status, servico: ag.servico,
      profissional: ag.especialista ? String(ag.especialista.nome).trim().split(/\s+/)[0] : null,
      primeiroNome: String(ag.nomeCliente || '').trim().split(/\s+/)[0],
      // Sinal ja pago: a pagina avisa antes de deixar remarcar.
      sinalPago: ag.sinalStatus === 'PAGO' ? Number(ag.sinalValor) || 0 : 0,
    },
  });
});

roteador.post('/confirmacao/:token', limitadorEscrita, async (req, res) => {
  try {
    const acao = req.body?.acao;
    if (acao !== 'CONFIRMAR' && acao !== 'REMARCAR') return res.status(422).json({ erro: 'Ação inválida.', campos: ['acao'] });
    const ag = await agendamentoPorToken(req.params.token);
    if (!ag) return res.status(404).json({ erro: 'Link inválido ou expirado.' });
    const r = await aplicarResposta({ agendamento: ag, acao, origem: 'CLIENTE_LINK' });
    res.status(r.ok ? 200 : 409).json(r);
  } catch (e) {
    console.error('[publico/confirmacao]', e);
    res.status(500).json({ erro: 'Erro ao registrar sua resposta.' });
  }
});

module.exports = roteador;
