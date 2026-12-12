// Conta do cliente final ("conta Sellergy"): entra com o telefone e um codigo
// de 6 digitos que chega pelo WhatsApp da loja/agenda onde ele esta. Sem
// senha. A sessao e um token proprio (segredo separado do painel), sem prazo.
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
const VALIDADE_SESSAO = '90d';
const MAX_CODIGOS_POR_HORA = 5;
// Sessao do cliente final nao vence: entrou uma vez, fica logado ate sair
// ("Sair" na conta) ou limpar o navegador.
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

function emitirToken(conta, { peloCodigo = false } = {}) {
  // Vence em 90 dias sem uso (a loja renova a cada visita, em /renovar).
  // `cod`: sessao aberta agora com o codigo do WhatsApp (so ela define senha).
  const dados = { sub: conta.id, tel: conta.telefone };
  if (peloCodigo) dados.cod = 1;
  return jwt.sign(dados, segredo(), { audience: AUDIENCIA, expiresIn: VALIDADE_SESSAO });
}

/** Confere (e gasta) o codigo mais recente desse telefone. Lanca erro se nao bater. */
async function conferirCodigo(chave, codigo) {
  const c = String(codigo || '').replace(/\D/g, '');
  if (!chave || c.length !== 6) throw erro('Digite o código de 6 números.', 422, { campos: ['codigo'] });

  const registro = await prisma.codigoAcessoCliente.findFirst({
    where: { telefone: chave, usadoEm: null }, orderBy: { criadoEm: 'desc' },
  });
  if (!registro || registro.expiraEm.getTime() < Date.now()) throw erro('Esse código venceu. Peça outro.', 422, { campos: ['codigo'] });
  // Reserva a tentativa ANTES de comparar (atomico): pedidos em rajada nao
  // passam todos pelo teto lendo o mesmo contador.
  const reserva = await prisma.codigoAcessoCliente.updateMany({
    where: { id: registro.id, usadoEm: null, tentativas: { lt: MAX_TENTATIVAS } },
    data: { tentativas: { increment: 1 } },
  });
  if (reserva.count !== 1) throw erro('Tentativas demais. Peça um código novo.', 429);

  const ok = crypto.timingSafeEqual(Buffer.from(registro.codigoHash, 'hex'), Buffer.from(hashCodigo(chave, c), 'hex'));
  if (!ok) throw erro('Código errado. Confira a mensagem no WhatsApp.', 422, { campos: ['codigo'] });
  // Uso unico (condicional: dois cliques juntos nao entram duas vezes).
  const uso = await prisma.codigoAcessoCliente.updateMany({ where: { id: registro.id, usadoEm: null }, data: { usadoEm: new Date() } });
  if (uso.count !== 1) throw erro('Esse código já foi usado. Peça outro.');
}

/** Sessao aberta: marca o acesso, capta no negocio de onde veio e devolve o token. */
async function abrirSessao(conta, clienteId, opcoes = {}) {
  // Entrou pela loja/agenda (link do Instagram, por exemplo): vira contato
  // desse negocio na hora, mesmo sem comprar, e entra nas campanhas.
  if (clienteId) await captarNoNegocio(conta, clienteId).catch((e) => console.error('[conta-cliente/captar]', e?.message));
  // Foto do perfil do WhatsApp: o numero do negocio busca e a conta recebe em
  // seguida (aparece no proximo carregamento). Sem foto ainda, ou vencida.
  if (clienteId) require('../conversas/fotoContato').pedir({ clienteId, telefone: conta.telefone });
  return { token: emitirToken(conta, opcoes), conta: await contaComFoto(conta) };
}

/** Entrar so com o codigo (sem senha, ou "esqueci a senha"). Cria a conta na 1a vez. */
async function entrar({ telefone, codigo, clienteId = null }) {
  const chave = chaveTelefone(telefone);
  await conferirCodigo(chave, codigo);
  const conta = await prisma.contaCliente.upsert({
    where: { telefone: chave },
    create: { telefone: chave, ultimoAcesso: new Date() },
    update: { ultimoAcesso: new Date() },
  });
  return abrirSessao(conta, clienteId, { peloCodigo: true });
}

const SENHA_MIN = 6;
const JANELA_SENHA_MS = 15 * 60 * 1000;

/** Pode definir senha: sessao aberta pelo codigo ha no maximo 15 minutos. PURA. */
function podeDefinirSenha(sessao, agora = Date.now()) {
  if (!sessao?.peloCodigo || !sessao.emitidoEm) return false;
  return agora - sessao.emitidoEm * 1000 <= JANELA_SENHA_MS;
}
const lerSenha = (s) => (typeof s === 'string' && s.length >= SENHA_MIN && s.length <= 72 ? s : null);

/** Ja tem conta com esse numero? (pra tela mostrar "senha" ou "criar conta"). */
async function situacao(telefone) {
  const chave = chaveTelefone(telefone);
  if (!chave) throw erro('Confira o número do WhatsApp, com DDD.', 422, { campos: ['telefone'] });
  const c = await prisma.contaCliente.findUnique({ where: { telefone: chave }, select: { senhaHash: true } });
  return { temConta: Boolean(c?.senhaHash) };
}

/** Numero + senha. Mesma mensagem pra numero sem conta e senha errada. */
async function entrarComSenha({ telefone, senha, clienteId = null }) {
  const chave = chaveTelefone(telefone);
  const bcrypt = require('bcryptjs');
  const conta = chave ? await prisma.contaCliente.findUnique({ where: { telefone: chave } }) : null;
  const ok = conta?.senhaHash && typeof senha === 'string' ? await bcrypt.compare(senha, conta.senhaHash) : false;
  if (!ok) throw erro('Número ou senha não conferem.', 422, { campos: ['senha'] });
  const atual = await prisma.contaCliente.update({ where: { id: conta.id }, data: { ultimoAcesso: new Date() } });
  return abrirSessao(atual, clienteId);
}

/**
 * Criar conta: numero, nome, e-mail, senha (e aniversario, opcional). O
 * codigo do WhatsApp confirma o numero uma vez so; depois e numero + senha.
 * Conta antiga so com codigo ganha a senha aqui.
 */
async function cadastrar({ telefone, codigo, nome, email, dataNascimento, senha, clienteId = null }) {
  const chave = chaveTelefone(telefone);
  const campos = [];
  const n = String(nome || '').trim().slice(0, 80);
  if (n.length < 2) campos.push('nome');
  const e = lerEmail(email);
  if (!e.ok || !e.valor) campos.push('email');
  const nasc = lerNascimento(dataNascimento);
  if (!nasc.ok) campos.push('dataNascimento');
  if (!lerSenha(senha)) campos.push('senha');
  if (!chave) campos.push('telefone');
  if (campos.length) throw erro('Confira os campos destacados.', 422, { campos });

  await conferirCodigo(chave, codigo);
  const bcrypt = require('bcryptjs');
  // Senha (re)definida com o codigo: as sessoes abertas antes caem.
  const dados = { nome: n, email: e.valor, senhaHash: await bcrypt.hash(senha, 10), ultimoAcesso: new Date(), sessoesDesde: segundoAtual() };
  if (nasc.valor) dados.dataNascimento = nasc.valor;
  const conta = await prisma.contaCliente.upsert({ where: { telefone: chave }, create: { telefone: chave, ...dados }, update: dados });
  await completarCadastros(conta).catch(() => {});
  return abrirSessao(conta, clienteId, { peloCodigo: true });
}

/** Normaliza um endereco salvo (mesmos campos do checkout). PURA. */
function lerEndereco(e) {
  if (!e || typeof e !== 'object') return null;
  const t = (v, max = 120) => String(v ?? '').trim().slice(0, max);
  const end = {
    id: t(e.id, 40) || crypto.randomUUID(),
    apelido: t(e.apelido, 30),
    cep: t(e.cep, 9).replace(/[^\d-]/g, ''), rua: t(e.rua), numero: t(e.numero, 20), semNumero: Boolean(e.semNumero),
    quadra: t(e.quadra, 20), lote: t(e.lote, 20), complemento: t(e.complemento, 80), bairro: t(e.bairro, 80),
    cidade: t(e.cidade, 80), uf: t(e.uf, 2).toUpperCase(), referencia: t(e.referencia, 120),
  };
  if (end.cep.replace(/\D/g, '').length !== 8 || !end.rua || !end.cidade) return null;
  if (end.semNumero ? !(end.quadra && end.lote) : !end.numero) return null;
  return end;
}

/** Troca a lista de enderecos salvos (ate 5, o 1o e o principal). */
async function salvarEnderecos(sessao, lista) {
  if (!Array.isArray(lista)) throw erro('Lista de endereços inválida.');
  const enderecos = lista.slice(0, 5).map(lerEndereco);
  if (enderecos.some((x) => !x)) throw erro('Confira o endereço: CEP, rua, número e cidade.', 422, { campos: ['endereco'] });
  const conta = await prisma.contaCliente.update({ where: { id: sessao.contaId }, data: { enderecos } });
  return contaComFoto(conta);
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
    // maxAge: token antigo, emitido sem prazo, tambem vence pela data de emissao.
    const p = jwt.verify(m[1], segredo(), { audience: AUDIENCIA, maxAge: VALIDADE_SESSAO });
    return p?.sub && p?.tel ? { contaId: p.sub, telefone: p.tel, emitidoEm: Number(p.iat) || 0, peloCodigo: p.cod === 1 } : null;
  } catch {
    return null;
  }
}

/** A sessao foi aberta antes do corte da conta (senha trocada depois)? PURA. */
function sessaoCortada(sessao, sessoesDesde) {
  if (!sessoesDesde) return false;
  return Number(sessao?.emitidoEm || 0) * 1000 < new Date(sessoesDesde).getTime();
}

/** Inicio do segundo atual (o `iat` do token e em segundos). */
function segundoAtual(agora = Date.now()) {
  return new Date(Math.floor(agora / 1000) * 1000);
}

/**
 * Sessao conferida no BANCO: alem do token valido, a conta precisa existir e
 * o token nao pode ser anterior a ultima troca de senha. E a que as rotas usam.
 */
async function lerSessaoConferida(req) {
  const s = lerSessao(req);
  if (!s) return null;
  const conta = await prisma.contaCliente.findUnique({ where: { id: s.contaId }, select: { sessoesDesde: true } });
  if (!conta || sessaoCortada(s, conta.sessoesDesde)) return null;
  return s;
}

/** Conta + endereco temporario da foto do perfil (bucket privado). */
async function contaComFoto(c) {
  const publica = contaPublica(c);
  if (!c.fotoChave) return { ...publica, fotoUrl: null };
  const { urlAssinada } = require('../storage/minio');
  const fotoUrl = await urlAssinada(c.fotoChave).catch(() => null);
  return { ...publica, fotoUrl };
}

function contaPublica(c) {
  return {
    id: c.id,
    telefone: telefoneParaExibir(c.telefone),
    nome: c.nome,
    email: c.email,
    dataNascimento: c.dataNascimento ? c.dataNascimento.toISOString().slice(0, 10) : null,
    lembretes: c.lembretes,
    temSenha: Boolean(c.senhaHash),
    enderecos: Array.isArray(c.enderecos) ? c.enderecos : [],
    completa: Boolean(c.nome && c.email && c.senhaHash),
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
  if (corpo.senha !== undefined) {
    if (!lerSenha(corpo.senha)) throw erro(`A senha precisa de pelo menos ${SENHA_MIN} caracteres.`, 422, { campos: ['senha'] });
    // Senha nova so logo depois de confirmar o codigo do WhatsApp: um token
    // vazado nao consegue trocar a senha e ficar com a conta.
    if (!podeDefinirSenha(sessao)) throw erro('Pra trocar a senha, confirme de novo o código do WhatsApp.', 403, { codigo: 'PEDE_CODIGO' });
    data.senhaHash = await require('bcryptjs').hash(corpo.senha, 10);
    // Derruba as sessoes abertas antes desta (outros aparelhos, token vazado).
    data.sessoesDesde = new Date(sessao.emitidoEm * 1000);
  }
  const conta = await prisma.contaCliente.update({ where: { id: sessao.contaId }, data });

  await completarCadastros(conta);
  return contaComFoto(conta);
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

/**
 * Visita com sessao aberta: devolve um token novo (prazo recomeca) e capta o
 * cliente no negocio da loja/agenda que ele abriu (entra nas campanhas dela).
 */
async function renovarSessao(sessao, clienteId = null) {
  const conta = await prisma.contaCliente.findUnique({ where: { id: sessao.contaId } });
  if (!conta) throw erro('Sessão expirada. Entre de novo.', 401);
  const atual = await prisma.contaCliente.update({ where: { id: conta.id }, data: { ultimoAcesso: new Date() } });
  return abrirSessao(atual, clienteId);
}

async function minhaConta(sessao) {
  const conta = await prisma.contaCliente.findUnique({ where: { id: sessao.contaId } });
  if (!conta) throw erro('Sessão expirada. Entre de novo.', 401);
  return contaComFoto(conta);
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
      // O presente vale desde o lancamento da campanha: a mensagem pode ficar
      // na fila (numero por QR Code so envia das 8h as 20h) ou falhar, e o
      // codigo ja resgata do mesmo jeito. Por isso nao filtra pelo status.
      where: { leadId: { in: leads.map((l) => l.id) }, codigo: { not: null } },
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
    // A logo enviada pelo painel fica no banco como data-URL (pesada demais pra
    // vir no resumo): a tela busca pela rota publica /og/logo/:clienteId.
    logoCaminho: n.brandLogo && String(n.brandLogo).startsWith('data:image/') ? `/og/logo/${n.id}` : null,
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

  const pacotes = await require('../agenda/pacotesPublico').meusPacotes(
    leads.filter((l) => porId.has(l.clienteId)),
    nomeDe,
    (id) => { const n = porId.get(id); return n?.slugPublico && n.modulosLiberados?.AGENDA ? `${base}/agendar/${n.slugPublico}` : null; },
  ).catch((e) => { console.error('[conta/resumo] pacotes', e?.message); return []; });

  return { lugares, pedidos, horarios, presentes, pacotes };
}

/** Cancela (com devolucao) um pacote pago pelo site ha menos de 24 h. */
async function cancelarPacote(sessao, id) {
  const leads = await leadsDoTelefone(sessao.telefone);
  return require('../agenda/pacotesPublico').cancelarCompraPaga({ leads, id });
}

module.exports = {
  cancelarPacote,
  pedirCodigo, entrar, lerSessao, lerSessaoConferida, sessaoCortada, podeDefinirSenha, renovarSessao, minhaConta, salvarPerfil, resumo, completarCadastrosDaSessao,
  situacao, entrarComSenha, cadastrar, salvarEnderecos, lerEndereco,
  // puras
  lerNascimento, lerEmail,
};
