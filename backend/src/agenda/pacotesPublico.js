// Pacotes pro CLIENTE FINAL: vitrine na pagina de agendamento, compra com
// Pix ou cartao na propria pagina e "Meus pacotes" na conta.
//
// Compra pelo link nasce AGUARDANDO (nao da pra usar sessao sem pagar). O
// pagamento confirmado ativa o pacote e a validade passa a contar dali
// (pacotes.parcelaPaga). Compra abandonada some sozinha em 24 h
// (limparComprasAbandonadas, chamada na rotina de vencimento).

const prisma = require('../prisma');
const pacotes = require('./pacotes');
const { temRecurso } = require('../planos/recursos');
const { mesmoTelefone, round2 } = require('./utilAgenda');

const AGUARDANDO = 'AGUARDANDO';
const PRAZO_COMPRA_MS = 24 * 3600 * 1000;

const falha = (status, erro, codigo, campos) => Object.assign(new Error(erro), { status, codigo, campos });

/** Pacote pronto pra vitrine: preco, valor por sessao e economia. PURA. */
function paraVitrine(modelo, precoAvulso) {
  const valorSessao = round2(modelo.preco / modelo.sessoes);
  const cheio = Number.isFinite(precoAvulso) ? round2(precoAvulso * modelo.sessoes) : null;
  const economia = cheio !== null && cheio > modelo.preco ? round2(cheio - modelo.preco) : 0;
  return {
    id: modelo.id, nome: modelo.nome, servico: modelo.servico, produtoId: modelo.produtoId,
    sessoes: modelo.sessoes, preco: modelo.preco, valorSessao,
    precoAvulso: Number.isFinite(precoAvulso) ? precoAvulso : null,
    economia, descontoPct: economia > 0 ? Math.round((economia / cheio) * 100) : 0,
    validadeDias: modelo.validadeDias, intervaloMinDias: modelo.intervaloMinDias || null,
  };
}

/** Situacao da compra pra tela do cliente. PURA. */
function situacaoDaCompra(pacote, agora = new Date()) {
  if (!pacote) return 'INEXISTENTE';
  if (pacote.status === 'CANCELADO') return 'CANCELADO';
  if (pacote.status !== AGUARDANDO) return 'PAGO';
  return agora.getTime() - new Date(pacote.criadoEm).getTime() > PRAZO_COMPRA_MS ? 'EXPIRADO' : 'PENDENTE';
}

/** Pacotes a venda de um negocio (so de servico visivel no link). */
async function vitrine(cliente) {
  if (!temRecurso(cliente, 'pacotes')) return [];
  const modelos = await prisma.pacoteModelo.findMany({ where: { clienteId: cliente.id, ativo: true, produtoId: { not: null } }, orderBy: [{ servico: 'asc' }, { sessoes: 'asc' }] });
  if (modelos.length === 0) return [];
  const servicos = await prisma.produto.findMany({
    where: { clienteId: cliente.id, tipo: 'SERVICO', visibilidade: 'ATIVO', id: { in: [...new Set(modelos.map((m) => m.produtoId))] } },
    select: { id: true, variacoes: { select: { preco: true } } },
  });
  const avulso = new Map(servicos.map((s) => [s.id, s.variacoes.length ? Math.min(...s.variacoes.map((v) => v.preco)) : NaN]));
  return modelos.filter((m) => avulso.has(m.produtoId)).map((m) => paraVitrine(m, avulso.get(m.produtoId)));
}

async function qrImagemDe(qrCode) {
  if (!qrCode) return null;
  try { return await require('qrcode').toDataURL(qrCode, { margin: 1, width: 240 }); } catch { return null; }
}

/** O que a tela de pagamento precisa (sem dado de outra cliente). */
async function compraParaTela(pacote, nomeModelo) {
  const status = situacaoDaCompra(pacote);
  const pendente = status === 'PENDENTE';
  const cob = pendente
    ? await prisma.cobranca.findFirst({ where: { clienteId: pacote.clienteId, origem: 'PACOTE', refId: pacote.id, status: 'PENDENTE', metodo: 'PIX' }, orderBy: { criadoEm: 'desc' }, select: { qrCode: true } })
    : null;
  return {
    id: pacote.id, status, nome: nomeModelo, sessoes: pacote.sessoesTotal, valor: pacote.valor,
    expiraEm: pendente ? new Date(new Date(pacote.criadoEm).getTime() + PRAZO_COMPRA_MS) : null,
    qrCode: cob?.qrCode || null, qrImagem: await qrImagemDe(cob?.qrCode),
    cartao: pendente ? await require('../services/pagamentoCartao').opcoesCartao(pacote.clienteId).catch(() => null) : null,
    validoAte: status === 'PAGO' ? pacote.validoAte : null,
  };
}

/** Gera (ou tenta de novo) o Pix da compra. Devolve true se gerou. */
async function gerarPix(pacote, modelo, lead, cpfCnpj = null) {
  const ja = await prisma.cobranca.findFirst({ where: { clienteId: pacote.clienteId, origem: 'PACOTE', refId: pacote.id, status: 'PENDENTE', metodo: 'PIX', qrCode: { not: null } }, select: { id: true } });
  if (ja) return true;
  try {
    const cob = await pacotes.cobrarParcela({ pacote, nomeModelo: modelo.nome, lead, numero: 1, vencimento: new Date(Date.now() + PRAZO_COMPRA_MS), cpfCnpj });
    return Boolean(cob?.qrCode);
  } catch (e) {
    if (e?.status === 422) throw e; // CPF que o banco pede: a tela pergunta
    console.error('[pacotes/publico] pix', e?.message);
    return false;
  }
}

/**
 * Compra pelo link. `sessao` e a conta do cliente final (telefone confirmado).
 * Reaproveita a compra pendente do mesmo pacote em vez de abrir outra.
 */
async function comprar({ cliente, modeloId, sessao, cpfCnpj = null }) {
  if (!temRecurso(cliente, 'pacotes')) throw falha(404, 'Pacote indisponível.');
  const modelo = typeof modeloId === 'string' ? await prisma.pacoteModelo.findFirst({ where: { id: modeloId, clienteId: cliente.id, ativo: true } }) : null;
  if (!modelo) throw falha(404, 'Esse pacote não está mais à venda.');
  if (!(await require('./sinal').pagamentoConfigurado(cliente.id))) throw falha(409, 'A compra online não está disponível. Fale com o estabelecimento.', 'SEM_PAGAMENTO');

  const conta = await prisma.contaCliente.findUnique({ where: { id: sessao.contaId }, select: { nome: true, email: true } });
  const pacote = await prisma.$transaction(async (tx) => {
    await require('../utils/locks').lockClienteAdvisory(tx, cliente.id);
    const leads = await tx.lead.findMany({ where: { clienteId: cliente.id, telefone: { not: null } }, select: { id: true, nome: true, telefone: true } });
    let lead = leads.find((l) => mesmoTelefone(l.telefone, sessao.telefone)) || null;
    if (!lead) {
      lead = await tx.lead.create({
        data: { clienteId: cliente.id, nome: (conta?.nome || 'Cliente').slice(0, 80), telefone: sessao.telefone, email: conta?.email || null, origem: 'PACOTE', valor: 0 },
        select: { id: true, nome: true, telefone: true },
      });
    }
    const aberta = await tx.pacoteCliente.findFirst({
      where: { clienteId: cliente.id, modeloId: modelo.id, leadId: lead.id, status: AGUARDANDO, criadoEm: { gte: new Date(Date.now() - PRAZO_COMPRA_MS) } },
    });
    const p = aberta || await tx.pacoteCliente.create({
      data: {
        clienteId: cliente.id, modeloId: modelo.id, leadId: lead.id, sessoesTotal: modelo.sessoes, valor: modelo.preco,
        parcelas: 1, parcelasPagas: 0, status: AGUARDANDO, validoAte: pacotes.validoAteDe(new Date(), modelo.validadeDias),
      },
    });
    return { ...p, lead };
  }, { timeout: 15000 });

  const pixOk = await gerarPix(pacote, modelo, pacote.lead, cpfCnpj);
  return { ...(await compraParaTela(pacote, modelo.nome)), pixFalhou: !pixOk };
}

/** Compra pelo id (uuid que so quem comprou conhece). */
async function compraPorId(cliente, id) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return prisma.pacoteCliente.findFirst({ where: { id, clienteId: cliente.id }, include: { modelo: { select: { nome: true, validadeDias: true } } } });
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

/** Compra pelo link que ninguem pagou em 24 h: some (e o Pix aberto cai). */
async function limparComprasAbandonadas(agora = new Date()) {
  const velhas = await prisma.pacoteCliente.findMany({
    where: { status: AGUARDANDO, criadoEm: { lt: new Date(agora.getTime() - PRAZO_COMPRA_MS) } }, select: { id: true, clienteId: true }, take: 500,
  });
  let removidas = 0;
  for (const p of velhas) {
    const paga = await prisma.cobranca.findFirst({ where: { clienteId: p.clienteId, origem: 'PACOTE', refId: p.id, status: 'PAGO' }, select: { id: true } });
    if (paga) continue; // pagou e o gancho ainda nao rodou: nao mexe
    await prisma.cobranca.updateMany({ where: { clienteId: p.clienteId, origem: 'PACOTE', refId: p.id, status: 'PENDENTE' }, data: { status: 'CANCELADO' } });
    const r = await prisma.pacoteCliente.deleteMany({ where: { id: p.id, status: AGUARDANDO } });
    removidas += r.count;
  }
  return { removidas };
}

module.exports = {
  AGUARDANDO, PRAZO_COMPRA_MS,
  paraVitrine, situacaoDaCompra,
  vitrine, comprar, compraPorId, compraParaTela, gerarPix, meusPacotes, limparComprasAbandonadas,
};
