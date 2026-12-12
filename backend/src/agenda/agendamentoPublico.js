// Regras do agendamento feito pelo proprio cliente final: pelo link publico
// (routes/publico.routes.js) e pela IA do WhatsApp (services/iaFerramentas/
// agendar.js). Um lugar so pra validar servico/profissional, achar horario
// livre e gravar — os dois caminhos marcam do mesmo jeito.

const prisma = require('../prisma');
const presentes = require('../services/campanhaPresente');
const { temRecurso } = require('../planos/recursos');
const { situacaoAssinatura } = require('../assinatura/situacao');
const { resumoDosDias } = require('../services/agendaSlots');
const { lockClienteAdvisory } = require('../utils/locks');
const sinal = require('./sinal');
const pacotes = require('./pacotes');
const { mesmoTelefone } = require('./utilAgenda');

const DIAS_MAX_ANTECEDENCIA = 60;
const DURACAO_PADRAO_MIN = 30;
const QUALQUER = 'qualquer';

const CAMPOS_NEGOCIO = {
  id: true, nome: true, brandNome: true, brandLogo: true, status: true,
  plano: true, statusAssinatura: true, trialAte: true, modulosLiberados: true,
  pacotePagamento: true,
};

/** Negocio pode receber agendamento online (ativo, em dia, Agenda liberada). */
function agendaOnlineLiberada(cliente) {
  if (!cliente || cliente.status !== 'ACTIVE') return false;
  if (!situacaoAssinatura(cliente).podeOperar) return false;
  if (!temRecurso(cliente, 'linkAgendamento')) return false;
  return cliente.modulosLiberados?.AGENDA === true;
}

async function negocioPorSlug(slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const cliente = await prisma.cliente.findUnique({ where: { slugPublico: slug }, select: CAMPOS_NEGOCIO });
  return agendaOnlineLiberada(cliente) ? cliente : null;
}

async function negocioPorId(clienteId) {
  const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: CAMPOS_NEGOCIO });
  return agendaOnlineLiberada(cliente) ? cliente : null;
}

/** Preco entre 0 e 1 milhao e duracao (se houver) de 5 min a 12 h. */
function variacaoPublicavel(v) {
  if (!v || !Number.isFinite(v.preco) || v.preco < 0 || v.preco > 1_000_000) return false;
  if (v.duracaoMin != null && (!Number.isInteger(v.duracaoMin) || v.duracaoMin < 5 || v.duracaoMin > 720)) return false;
  return true;
}

/** Servicos ativos com variacoes e primeiro nome dos profissionais. */
async function servicosDoNegocio(clienteId) {
  const todos = await prisma.especialista.findMany({
    where: { clienteId, ativo: true }, select: { id: true, nome: true, ativo: true }, orderBy: { nome: 'asc' },
  });
  const servicos = await prisma.produto.findMany({
    where: { clienteId, tipo: 'SERVICO', visibilidade: 'ATIVO' },
    select: {
      id: true, nome: true, descricao: true, imagemUrl: true, categoria: { select: { nome: true } },
      variacoes: { select: { id: true, nome: true, preco: true, duracaoMin: true }, orderBy: { preco: 'asc' } },
      especialistas: { select: { especialista: { select: { id: true, nome: true, ativo: true } } } },
    },
    orderBy: { nome: 'asc' },
  });
  return servicos
    .map((s) => ({
      id: s.id,
      nome: s.nome,
      descricao: s.descricao,
      // imagemUrl sai assinada pelo middleware global (bucket privado).
      imagemUrl: s.imagemUrl || null,
      categoria: s.categoria?.nome || null,
      variacoes: s.variacoes
        .filter(variacaoPublicavel)
        .map((v) => ({ ...v, duracaoMin: v.duracaoMin || DURACAO_PADRAO_MIN })),
      // Servico sem profissional marcado: todos os profissionais ativos atendem.
      profissionais: (s.especialistas.length ? s.especialistas.map((e) => e.especialista) : todos)
        .filter((e) => e.ativo)
        .map((e) => ({ id: e.id, nome: String(e.nome).trim().split(/\s+/)[0] })),
    }))
    .filter((s) => String(s.nome || '').trim() && s.variacoes.length > 0 && s.profissionais.length > 0);
}

function lerDia(texto) {
  if (typeof texto !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const dia = new Date(`${texto}T12:00:00`);
  if (Number.isNaN(dia.getTime())) return null;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const limite = new Date(hoje.getTime() + DIAS_MAX_ANTECEDENCIA * 86400000);
  if (dia < hoje || dia > limite) return null;
  return dia;
}

/** Profissionais ativos que fazem o servico (nenhum marcado = todos do negocio). */
async function profissionaisDoServico(clienteId, produtoId) {
  const vinculos = await prisma.especialistaServico.findMany({
    where: { produtoId, especialista: { clienteId } },
    select: { especialistaId: true, especialista: { select: { ativo: true } } },
  });
  if (vinculos.length) return vinculos.filter((v) => v.especialista.ativo).map((v) => v.especialistaId);
  const todos = await prisma.especialista.findMany({ where: { clienteId, ativo: true }, select: { id: true } });
  return todos.map((e) => e.id);
}

/**
 * Garante que o profissional faz o servico da variacao, no mesmo negocio.
 * especialistaId = 'qualquer' vale com todos que fazem o servico.
 * @returns {Promise<null | { variacao, especialistaIds: string[] }>}
 */
async function validarCombinacao(clienteId, especialistaId, variacaoId) {
  if (typeof especialistaId !== 'string' || typeof variacaoId !== 'string') return null;
  const variacao = await prisma.variacaoProduto.findFirst({
    where: { id: variacaoId, produto: { clienteId, tipo: 'SERVICO', visibilidade: 'ATIVO' } },
    select: { id: true, nome: true, preco: true, duracaoMin: true, produtoId: true, produto: { select: { nome: true } } },
  });
  if (!variacao || !variacaoPublicavel(variacao)) return null;
  const aptos = await profissionaisDoServico(clienteId, variacao.produtoId);
  if (especialistaId === QUALQUER) return aptos.length ? { variacao, especialistaIds: aptos } : null;
  return aptos.includes(especialistaId) ? { variacao, especialistaIds: [especialistaId] } : null;
}

/** Horarios livres de um dia (sem repetir o mesmo inicio entre profissionais). */
async function horariosLivres({ clienteId, combo, dia }) {
  const [r] = await resumoDosDias({
    clienteId, especialistaIds: combo.especialistaIds, dias: [dia],
    duracao: combo.variacao.duracaoMin || DURACAO_PADRAO_MIN,
  });
  const vistos = new Set();
  return (r?.horarios || [])
    .filter((h) => (vistos.has(h.inicio) ? false : vistos.add(h.inicio)))
    .map((h) => ({ inicio: h.inicio, fim: h.fim, especialistaId: h.especialistaId }));
}

function erroCampos(erro, campos, status = 422) {
  return Object.assign(new Error(erro), { status, campos });
}

/**
 * Valida e grava o agendamento; usa pacote ou cobra sinal quando o negocio
 * configurou. Lanca erro com .status (422 campos, 409 HORARIO_OCUPADO).
 * @returns {Promise<{agendamento:Object, pacote:Object|null, sinal:Object|null}>}
 */
async function criarAgendamento({ cliente, variacaoId, especialistaId, inicio, nome, telefone, origem = 'LINK_PUBLICO', presente = null, telefoneVerificado = null, pacoteModeloId = null, sessao = null, pacoteNaLoja = false, cpfCnpj = null, sinalObrigatorio = false }) {
  const nomeLimpo = typeof nome === 'string' ? nome.trim().slice(0, 80) : '';
  const telefoneDigitos = typeof telefone === 'string' ? telefone.replace(/\D/g, '') : '';
  const campos = [];
  if (nomeLimpo.length < 2) campos.push('nome');
  if (telefoneDigitos.length < 10 || telefoneDigitos.length > 13) campos.push('telefone');
  const dataInicio = new Date(inicio);
  if (Number.isNaN(dataInicio.getTime()) || dataInicio.getTime() <= Date.now()) campos.push('inicio');
  if (campos.length) throw erroCampos('Confira os campos destacados.', campos);

  const combo = await validarCombinacao(cliente.id, especialistaId, variacaoId);
  if (!combo) throw erroCampos('Serviço ou profissional inválido.', ['variacaoId', 'especialistaId']);
  const { variacao } = combo;

  // O horario pedido precisa estar na lista de livres (respeita jornada,
  // expediente e passo) — ninguem inventa horario. "Qualquer profissional":
  // fica com o primeiro que estiver livre nesse horario.
  const [resumo] = await resumoDosDias({
    clienteId: cliente.id, especialistaIds: combo.especialistaIds, dias: [dataInicio],
    duracao: variacao.duracaoMin || DURACAO_PADRAO_MIN,
  });
  const livre = (resumo?.horarios || []).find((h) => new Date(h.inicio).getTime() === dataInicio.getTime());
  const ocupadoErro = () => Object.assign(new Error('Esse horário acabou de ser ocupado. Escolha outro.'), { status: 409, codigo: 'HORARIO_OCUPADO' });
  if (!livre) throw ocupadoErro();
  const profissionalId = livre.especialistaId;

  const duracao = variacao.duracaoMin || DURACAO_PADRAO_MIN;
  const fim = new Date(dataInicio.getTime() + duracao * 60000);

  const agendamento = await prisma.$transaction(async (tx) => {
    // Lock do tenant + rechecagem: duas pessoas no mesmo horario, so uma leva.
    await lockClienteAdvisory(tx, cliente.id);
    const conflitos = await tx.agendamento.findMany({
      where: {
        clienteId: cliente.id, especialistaId: profissionalId, status: { not: 'CANCELED' },
        data: { lt: fim, gte: new Date(dataInicio.getTime() - 24 * 3600000) },
      },
      select: { data: true, duracao: true },
    });
    const ocupado = conflitos.some((c) => {
      const ini = new Date(c.data).getTime();
      return ini < fim.getTime() && ini + (c.duracao || DURACAO_PADRAO_MIN) * 60000 > dataInicio.getTime();
    });
    if (ocupado) throw ocupadoErro();

    // Lead: reaproveita pelo telefone completo (com DDD) ou cria.
    const leads = await tx.lead.findMany({ where: { clienteId: cliente.id, telefone: { not: null } }, select: { id: true, telefone: true } });
    let lead = leads.find((l) => mesmoTelefone(l.telefone, telefoneDigitos)) || null;
    if (!lead) {
      lead = await tx.lead.create({ data: { clienteId: cliente.id, nome: nomeLimpo, telefone: telefoneDigitos, origem: 'AGENDA_ONLINE', valor: 0 } });
    }

    // Presente de campanha: servico de brinde sai por R$ 0; desconto abate o preco.
    let uso = null;
    let preco = variacao.preco;
    let desconto = 0;
    const codigoPresente = presentes.normalizarCodigoPresente(presente);
    if (codigoPresente) {
      uso = await presentes.reservarUso(tx, { clienteId: cliente.id, codigo: codigoPresente, telefone: telefoneVerificado || telefoneDigitos, origem: 'AGENDA' });
      if (uso.presente.tipo === 'BRINDE') {
        if (uso.presente.brinde.produtoId !== variacao.produtoId) {
          throw erroCampos(`Esse presente vale para ${uso.presente.brinde.nome}. Escolha esse serviço.`, ['presente']);
        }
        desconto = Number(preco) || 0;
        preco = 0;
      } else {
        desconto = presentes.descontoSobre(uso.presente, Number(preco) || 0);
        preco = Math.max(0, Math.round(((Number(preco) || 0) - desconto) * 100) / 100);
      }
    }

    const criado = await tx.agendamento.create({
      data: {
        clienteId: cliente.id, leadId: lead.id, especialistaId: profissionalId,
        nomeCliente: nomeLimpo, telefoneCliente: telefoneDigitos,
        data: dataInicio, duracao,
        servico: variacao.nome && variacao.nome !== variacao.produto.nome ? `${variacao.produto.nome} — ${variacao.nome}` : variacao.produto.nome,
        preco, origem, status: 'PENDING',
        ...(uso ? { presenteCodigo: uso.envio.codigo } : {}),
      },
      select: {
        id: true, clienteId: true, leadId: true, data: true, duracao: true, servico: true, preco: true,
        nomeCliente: true, telefoneCliente: true, tokenConfirmacao: true,
      },
    });
    await tx.historicoAgendamento.create({
      data: { agendamentoId: criado.id, acao: 'CRIADO', usuarioNome: nomeLimpo, origem },
    });
    if (uso) await presentes.registrarResgate(tx, { clienteId: cliente.id, envio: uso.envio, origem: 'AGENDA', agendamentoId: criado.id, valorDesconto: desconto });
    return criado;
  });

  // Quem tem pacote desse servico usa o pacote (e nao paga sinal); senao,
  // cobra o sinal quando o negocio configurou.
  let pacoteUsado = null;
  if (temRecurso(cliente, 'pacotes')) {
    const lista = await pacotes.pacotesAtivosDaCliente({ clienteId: cliente.id, leadId: agendamento.leadId, telefone: telefoneDigitos });
    for (const p of lista.filter((x) => x.produtoId === variacao.produtoId && x.livres > 0)) {
      try {
        await pacotes.validarUsoNoAgendamento({
          clienteId: cliente.id, pacoteClienteId: p.id, leadId: agendamento.leadId, telefone: telefoneDigitos,
          servico: agendamento.servico, dataAgendamento: agendamento.data, ignorarAgendamentoId: agendamento.id,
        });
        await prisma.agendamento.update({ where: { id: agendamento.id }, data: { pacoteClienteId: p.id } });
        pacoteUsado = { nome: p.nome, restantes: p.livres - 1 };
        break;
      } catch (e) {
        if (!e.status) throw e;
      }
    }
  }
  // Escolheu levar o pacote na confirmacao: este horario vira a 1a sessao e
  // fica reservado ate o pagamento (agenda/pacotesPublico.js). Sem sinal.
  let compraPacote = null;
  let pedidoPacote = null;
  const pp = require('./pacotesPublico');
  const modo = pp.modoPagamento(cliente);
  const naLoja = modo === 'LOJA' || (modo === 'AMBOS' && pacoteNaLoja);
  if (!pacoteUsado && pacoteModeloId && naLoja) {
    // Paga o pacote na loja: o horario fica como sessao comum e a equipe e avisada.
    pedidoPacote = await pp.pedirNaLoja({ cliente, modeloId: pacoteModeloId, agendamento, produtoId: variacao.produtoId }).catch((e) => { console.error('[agendar] pacote na loja', e?.message); return null; });
  } else if (!pacoteUsado && pacoteModeloId && sessao) {
    try {
      compraPacote = await require('./pacotesPublico').comprar({ cliente, modeloId: pacoteModeloId, sessao, agendamento, produtoId: variacao.produtoId });
    } catch (e) {
      // Sem a compra o horario nao fica preso: solta e devolve o erro.
      await prisma.agendamento.updateMany({ where: { id: agendamento.id, status: 'PENDING' }, data: { status: 'CANCELED', pacoteClienteId: null } }).catch(() => {});
      throw e;
    }
  }
  let sinalCobrado = null;
  if (!pacoteUsado && !compraPacote) {
    const r = await sinal.cobrarSinal({ agendamento, produtoId: variacao.produtoId, cpfCnpj });
    if (r.cobrado) sinalCobrado = r.sinal;
    // Pelo link, sinal que era devido e nao pode ser cobrado NAO segura o
    // horario: sem isso bastava a cobranca falhar (cliente sem CPF, provedor
    // fora) pra reservar sem pagar. Solta o horario e diz o que falta.
    else if (sinalObrigatorio && ['SEM_CPF', 'CPF_INVALIDO', 'FALHA_COBRANCA'].includes(r.motivo)) {
      await prisma.agendamento.updateMany({ where: { id: agendamento.id, status: 'PENDING' }, data: { status: 'CANCELED' } }).catch(() => {});
      if (r.motivo === 'FALHA_COBRANCA') {
        throw Object.assign(new Error('Não deu pra gerar o Pix do sinal agora. Tente de novo em instantes.'), { status: 503, codigo: 'SINAL_INDISPONIVEL' });
      }
      throw Object.assign(new Error(r.motivo === 'CPF_INVALIDO' ? 'Confira o CPF: ele é usado para gerar o Pix do sinal.' : 'Informe seu CPF para gerar o Pix do sinal.'), { status: 422, codigo: 'PEDE_CPF', campos: ['cpfCnpj'] });
    }
  }

  return { agendamento, pacote: pacoteUsado, sinal: sinalCobrado, compraPacote, pedidoPacote };
}

module.exports = {
  DIAS_MAX_ANTECEDENCIA, DURACAO_PADRAO_MIN, QUALQUER,
  negocioPorSlug, negocioPorId, variacaoPublicavel, servicosDoNegocio,
  lerDia, validarCombinacao, horariosLivres, criarAgendamento,
};
