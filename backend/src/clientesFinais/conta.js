// Conta do cliente final ("conta Sellergy"): entra com o telefone e um codigo
// de 6 digitos que chega pelo WhatsApp da loja/agenda onde ele esta. Sem
// senha. A sessao e um token proprio (segredo separado do painel), 30 dias.
//
// Privacidade: a conta so enxerga o que e dela (pelo telefone verificado) e
// "Meus lugares" lista so os negocios onde ela ja e cliente. Nada de vitrine
// de outras lojas.

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const prisma = require('../prisma');
const { chaveTelefone } = require('../conversas/regras');
const { telefoneParaExibir } = require('./porTelefone');

const MINUTOS_CODIGO = 10;
const MAX_TENTATIVAS = 5;
const MAX_CODIGOS_POR_HORA = 5;
const DIAS_SESSAO = 30;
const AUDIENCIA = 'cliente-final';

function segredo() {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET nao configurado.');
  // Derivado e separado do painel: token de cliente nunca abre o painel.
  return crypto.createHash('sha256').update(`${process.env.JWT_SECRET}:cliente-final`).digest('hex');
}

const hashCodigo = (telefone, codigo) => crypto.createHmac('sha256', segredo()).update(`${telefone}:${codigo}`).digest('hex');

function erro(mensagem, status = 422, extra = {}) {
  return Object.assign(new Error(mensagem), { status, ...extra });
}

/** Data "AAAA-MM-DD" valida (ano 1900..hoje), gravada a meia-noite UTC. PURA. */
function lerNascimento(valor, agora = new Date()) {
  if (valor === null || valor === '' || valor === undefined) return { ok: true, valor: null };
  const m = String(valor).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { ok: false };
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCMonth() !== mes - 1 || ano < 1900 || d.getTime() > agora.getTime()) return { ok: false };
  return { ok: true, valor: d };
}

/** E-mail simples (vazio = sem e-mail). PURA. */
function lerEmail(valor) {
  const e = String(valor || '').trim().toLowerCase();
  if (!e) return { ok: true, valor: null };
  if (e.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return { ok: false };
  return { ok: true, valor: e };
}

/**
 * Gera e manda o codigo pelo WhatsApp do negocio (clienteId da loja/agenda
 * aberta). Limite: 5 codigos por hora por telefone.
 */
async function pedirCodigo({ telefone, clienteId, nomeNegocio }) {
  const chave = chaveTelefone(telefone);
  if (!chave) throw erro('Confira o número do WhatsApp, com DDD.', 422, { campos: ['telefone'] });
  const umaHora = new Date(Date.now() - 3600 * 1000);
  const recentes = await prisma.codigoAcessoCliente.count({ where: { telefone: chave, criadoEm: { gte: umaHora } } });
  if (recentes >= MAX_CODIGOS_POR_HORA) throw erro('Muitos códigos pedidos. Espere um pouco e tente de novo.', 429);

  const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await prisma.codigoAcessoCliente.create({
    data: { telefone: chave, codigoHash: hashCodigo(chave, codigo), expiraEm: new Date(Date.now() + MINUTOS_CODIGO * 60000) },
  });
  const { enviarMensagemTenant } = require('../services/mensagemTenant');
  await enviarMensagemTenant({
    clienteId,
    para: chave,
    texto: `Seu código para entrar${nomeNegocio ? ` em ${nomeNegocio}` : ''}: *${codigo}*\n\nVale por ${MINUTOS_CODIGO} minutos. Não passe esse código pra ninguém.`,
    tipo: 'conversa',
  });
  return { telefone: telefoneParaExibir(chave), minutos: MINUTOS_CODIGO };
}

function emitirToken(conta) {
  return jwt.sign({ sub: conta.id, tel: conta.telefone }, segredo(), { audience: AUDIENCIA, expiresIn: `${DIAS_SESSAO}d` });
}

/** Confere o codigo mais recente; acerta -> conta (cria se for a 1a vez) + token. */
async function entrar({ telefone, codigo, clienteId = null }) {
  const chave = chaveTelefone(telefone);
  const c = String(codigo || '').replace(/\D/g, '');
  if (!chave || c.length !== 6) throw erro('Digite o código de 6 números.', 422, { campos: ['codigo'] });

  const registro = await prisma.codigoAcessoCliente.findFirst({
    where: { telefone: chave, usadoEm: null }, orderBy: { criadoEm: 'desc' },
  });
  if (!registro || registro.expiraEm.getTime() < Date.now()) throw erro('Esse código venceu. Peça outro.', 422, { campos: ['codigo'] });
  if (registro.tentativas >= MAX_TENTATIVAS) throw erro('Tentativas demais. Peça um código novo.', 429);

  const ok = crypto.timingSafeEqual(Buffer.from(registro.codigoHash, 'hex'), Buffer.from(hashCodigo(chave, c), 'hex'));
  if (!ok) {
    await prisma.codigoAcessoCliente.update({ where: { id: registro.id }, data: { tentativas: { increment: 1 } } });
    throw erro('Código errado. Confira a mensagem no WhatsApp.', 422, { campos: ['codigo'] });
  }
  // Uso unico (condicional: dois cliques juntos nao entram duas vezes).
  const uso = await prisma.codigoAcessoCliente.updateMany({ where: { id: registro.id, usadoEm: null }, data: { usadoEm: new Date() } });
  if (uso.count !== 1) throw erro('Esse código já foi usado. Peça outro.');

  const conta = await prisma.contaCliente.upsert({
    where: { telefone: chave },
    create: { telefone: chave, ultimoAcesso: new Date() },
    update: { ultimoAcesso: new Date() },
  });
  // Entrou pela loja/agenda (link do Instagram, por exemplo): vira contato
  // desse negocio na hora, mesmo sem comprar, e entra nas campanhas.
  if (clienteId) await captarNoNegocio(conta, clienteId).catch((e) => console.error('[conta-cliente/captar]', e?.message));
  return { token: emitirToken(conta), conta: contaPublica(conta) };
}

/** Cadastro (Lead) da conta no negocio: acha pelo telefone ou cria (origem LOJA_ONLINE). */
async function captarNoNegocio(conta, clienteId) {
  const { acharOuCriarLead } = require('./porTelefone');
  await acharOuCriarLead({ clienteId, telefone: conta.telefone, nome: conta.nome, email: conta.email, origem: 'LOJA_ONLINE' });
  await completarCadastros(conta);
}

/** Le o token do header "Authorization: Cliente <token>". Nulo se nao tiver/for invalido. */
function lerSessao(req) {
  const h = String(req.headers?.authorization || '');
  const m = h.match(/^Cliente\s+(.+)$/i);
  if (!m) return null;
  try {
    const p = jwt.verify(m[1], segredo(), { audience: AUDIENCIA });
    return p?.sub && p?.tel ? { contaId: p.sub, telefone: p.tel } : null;
  } catch {
    return null;
  }
}

function contaPublica(c) {
  return {
    id: c.id,
    telefone: telefoneParaExibir(c.telefone),
    nome: c.nome,
    email: c.email,
    dataNascimento: c.dataNascimento ? c.dataNascimento.toISOString().slice(0, 10) : null,
    lembretes: c.lembretes,
    completa: Boolean(c.nome && c.dataNascimento),
  };
}

/** Cadastros (Lead) desse telefone em todos os negocios. */
async function leadsDoTelefone(chave) {
  const candidatos = await prisma.lead.findMany({
    where: { telefone: { contains: chave.slice(-4) } },
    select: { id: true, clienteId: true, telefone: true, nome: true, email: true, dataNascimento: true },
    take: 500,
  });
  return candidatos.filter((l) => chaveTelefone(l.telefone) === chave);
}

/**
 * Salva os dados da conta e completa o cadastro nas lojas onde ela ja e
 * cliente (so o que estiver vazio: nunca apaga o que o negocio digitou).
 */
async function salvarPerfil(sessao, corpo = {}) {
  const campos = [];
  const nome = typeof corpo.nome === 'string' ? corpo.nome.trim().slice(0, 80) : undefined;
  if (nome !== undefined && nome.length < 2) campos.push('nome');
  const nasc = corpo.dataNascimento !== undefined ? lerNascimento(corpo.dataNascimento) : { ok: true, valor: undefined };
  if (!nasc.ok) campos.push('dataNascimento');
  const email = corpo.email !== undefined ? lerEmail(corpo.email) : { ok: true, valor: undefined };
  if (!email.ok) campos.push('email');
  if (campos.length) throw erro('Confira os campos destacados.', 422, { campos });

  const data = {};
  if (nome !== undefined) data.nome = nome;
  if (nasc.valor !== undefined) data.dataNascimento = nasc.valor;
  if (email.valor !== undefined) data.email = email.valor;
  if (typeof corpo.lembretes === 'boolean') data.lembretes = corpo.lembretes;
  const conta = await prisma.contaCliente.update({ where: { id: sessao.contaId }, data });

  await completarCadastros(conta);
  return contaPublica(conta);
}

/**
 * Passa nome, e-mail e aniversario da conta pros cadastros (Lead) desse
 * telefone em todas as lojas. So preenche o que estiver vazio.
 */
async function completarCadastros(conta) {
  if (!conta?.telefone) return;
  const leads = await leadsDoTelefone(conta.telefone);
  for (const l of leads) {
    const completar = {};
    const nomeAutomatico = !l.nome?.trim() || /^Contato [(+\d]/.test(l.nome);
    if (nomeAutomatico && conta.nome) completar.nome = conta.nome;
    if (!l.email && conta.email) completar.email = conta.email;
    if (!l.dataNascimento && conta.dataNascimento) completar.dataNascimento = conta.dataNascimento;
    if (Object.keys(completar).length) await prisma.lead.update({ where: { id: l.id }, data: completar }).catch(() => {});
  }
}

/** Depois de um pedido/agendamento: o cadastro novo da loja ja nasce com os dados da conta. */
async function completarCadastrosDaSessao(sessao) {
  const conta = await prisma.contaCliente.findUnique({ where: { id: sessao.contaId } }).catch(() => null);
  await completarCadastros(conta);
}

async function minhaConta(sessao) {
  const conta = await prisma.contaCliente.findUnique({ where: { id: sessao.contaId } });
  if (!conta) throw erro('Sessão expirada. Entre de novo.', 401);
  return contaPublica(conta);
}

/** "Minha conta": lugares, pedidos, horarios e presentes (so desse telefone). */
async function resumo(sessao) {
  const chave = sessao.telefone;
  const base = (process.env.APP_URL_PUBLICA || '').replace(/\/$/, '');
  const leads = await leadsDoTelefone(chave);
  const clienteIds = [...new Set(leads.map((l) => l.clienteId))];

  const [negocios, pedidosBrutos, agendamentosBrutos, envios] = await Promise.all([
    clienteIds.length ? prisma.cliente.findMany({
      where: { id: { in: clienteIds }, status: 'ACTIVE' },
      select: { id: true, nome: true, brandNome: true, brandLogo: true, slugPublico: true, modulosLiberados: true, configuracaoCatalogo: { select: { online: true } } },
    }) : [],
    prisma.pedido.findMany({
      where: { telefone: { contains: chave.slice(-4) } },
      select: { clienteId: true, numero: true, total: true, status: true, criadoEm: true, tokenPublico: true, telefone: true },
      orderBy: { criadoEm: 'desc' },
      take: 60,
    }),
    prisma.agendamento.findMany({
      where: { telefoneCliente: { contains: chave.slice(-4) }, data: { gte: new Date(Date.now() - 2 * 3600 * 1000) }, status: { not: 'CANCELED' } },
      select: { clienteId: true, data: true, servico: true, status: true, telefoneCliente: true, especialista: { select: { nome: true } } },
      orderBy: { data: 'asc' },
      take: 40,
    }),
    leads.length ? prisma.campanhaEnvio.findMany({
      where: { leadId: { in: leads.map((l) => l.id) }, codigo: { not: null }, status: 'ENVIADO' },
      select: { codigo: true, usos: true, campanha: { select: { clienteId: true, presente: true, totalResgates: true } } },
      orderBy: { criadoEm: 'desc' },
      take: 40,
    }) : [],
  ]);

  const porId = new Map(negocios.map((n) => [n.id, n]));
  const nomeDe = (id) => { const n = porId.get(id); return (n?.brandNome || n?.nome || '').trim() || 'Loja'; };
  const { descreverPresente, motivoRecusa } = require('../services/campanhaPresente');

  const lugares = negocios.map((n) => ({
    nome: nomeDe(n.id),
    logo: n.brandLogo && !String(n.brandLogo).startsWith('data:') ? n.brandLogo : null,
    loja: n.slugPublico && n.configuracaoCatalogo?.online ? `${base}/loja/${n.slugPublico}` : null,
    agenda: n.slugPublico && n.modulosLiberados?.AGENDA ? `${base}/agendar/${n.slugPublico}` : null,
  })).filter((l) => l.loja || l.agenda);

  const pedidos = pedidosBrutos.filter((p) => chaveTelefone(p.telefone) === chave && porId.has(p.clienteId)).slice(0, 20).map((p) => ({
    loja: nomeDe(p.clienteId), numero: p.numero, total: p.total, status: p.status, criadoEm: p.criadoEm, link: `${base}/pedido/${p.tokenPublico}`,
  }));
  const horarios = agendamentosBrutos.filter((a) => chaveTelefone(a.telefoneCliente) === chave && porId.has(a.clienteId)).slice(0, 20).map((a) => ({
    lugar: nomeDe(a.clienteId), data: a.data, servico: a.servico, profissional: a.especialista?.nome || null, status: a.status,
  }));
  const presentes = envios.filter((e) => e.campanha.presente && porId.has(e.campanha.clienteId)).map((e) => {
    const p = e.campanha.presente;
    const n = porId.get(e.campanha.clienteId);
    const ehServico = p.brinde?.tipoProduto === 'SERVICO' || false;
    const destino = p.tipo === 'BRINDE' ? (ehServico ? 'agendar' : 'loja') : (n.configuracaoCatalogo?.online ? 'loja' : 'agendar');
    return {
      lugar: nomeDe(e.campanha.clienteId),
      descricao: descreverPresente(p),
      usados: e.usos,
      limite: p.usosPorCliente,
      validoAte: p.validoAte,
      valido: !motivoRecusa({ presente: p, usos: e.usos, totalResgates: e.campanha.totalResgates }),
      link: n.slugPublico ? `${base}/${destino}/${n.slugPublico}?p=${encodeURIComponent(e.codigo)}` : null,
    };
  });

  return { lugares, pedidos, horarios, presentes };
}

module.exports = {
  pedirCodigo, entrar, lerSessao, minhaConta, salvarPerfil, resumo, completarCadastrosDaSessao,
  // puras
  lerNascimento, lerEmail,
};
