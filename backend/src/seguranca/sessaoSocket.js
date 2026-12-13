// =====================================================================
// Sessao do Socket.IO conferida no BANCO (igual ao middleware HTTP).
// =====================================================================
// O handshake so validava a assinatura do JWT: quem saiu, foi excluido,
// rebaixado ou desativado continuava conectando ate o token vencer, e
// recebia os eventos do negocio (inclusive o QR de pareamento do WhatsApp).
// Aqui valem as mesmas regras do HTTP: lista de tokens encerrados, versao
// da sessao, usuario existente e, no painel, papel nao desativado.
// =====================================================================

const sessaoUsuario = require('./sessaoUsuario');
const { papelDe, DESATIVADO } = require('./papeis');

let prismaCache = null;
function obterPrisma() {
  if (!prismaCache) prismaCache = require('../prisma');
  return prismaCache;
}

/**
 * Devolve o usuario que vale pro socket (perfil/clienteId do banco) ou null.
 * Dependencias injetaveis pra teste.
 */
async function usuarioDoSocket(dados, token, deps = {}) {
  const tokenRevogado = deps.tokenRevogado || sessaoUsuario.tokenRevogado;
  const carregarUsuario = deps.carregarUsuario || sessaoUsuario.carregarUsuario;
  const carregarPapelAdmin = deps.carregarPapelAdmin
    || (async (id) => (await obterPrisma().usuario.findUnique({ where: { id }, select: { papelAdmin: true } }))?.papelAdmin);

  if (!dados?.id || !dados?.perfil || dados.etapa || dados.suporte) return null;
  if (await tokenRevogado(token)) return null;
  const atual = await carregarUsuario(dados.id);
  if (!sessaoUsuario.conferirSessao(dados, atual).ok) return null;
  if (atual.perfil === 'ADMIN' && papelDe(await carregarPapelAdmin(atual.id)) === DESATIVADO) return null;
  return { ...dados, perfil: atual.perfil, clienteId: atual.clienteId || null, permissoes: atual.permissoes || null };
}

/** Pode ver o pareamento do bot (QR/status)? Dono, administrador ou quem tem BOTS.visualizar. PURA. */
function podeVerBots(usuario) {
  if (!usuario) return false;
  if (['ADMIN', 'CLIENT', 'ADMINISTRADOR'].includes(usuario.perfil)) return true;
  return usuario.permissoes?.BOTS?.visualizar === true;
}

module.exports = { usuarioDoSocket, podeVerBots };
