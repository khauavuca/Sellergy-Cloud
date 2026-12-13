// E-mail pro DONO do negocio (usuarios CLIENT da conta; sem nenhum, o e-mail
// do cadastro). Best-effort: nunca derruba o fluxo que chamou.

const prisma = require('../prisma');
const { enviarEmail } = require('./email');
const { montarEmail } = require('./emailModelo');

async function destinosDoDono(clienteId) {
  const [cliente, donos] = await Promise.all([
    prisma.cliente.findUnique({ where: { id: clienteId }, select: { nome: true, brandNome: true, email: true } }),
    prisma.usuario.findMany({ where: { clienteId, perfil: 'CLIENT' }, select: { email: true } }),
  ]);
  const destinos = [...new Set(donos.map((u) => u.email).filter(Boolean))];
  if (destinos.length === 0 && cliente?.email) destinos.push(cliente.email);
  return { destinos, nomeNegocio: cliente?.brandNome || cliente?.nome || null };
}

/** Monta com o modelo unico e manda. Devolve { ok, motivo? }. */
async function enviarAoDono(clienteId, conteudo) {
  try {
    const { destinos, nomeNegocio } = await destinosDoDono(clienteId);
    if (destinos.length === 0) return { ok: false, motivo: 'SEM_DESTINO' };
    return await enviarEmail({ para: destinos, ...montarEmail({ saudacao: nomeNegocio ? `Olá, ${nomeNegocio}!` : 'Olá!', ...conteudo }) });
  } catch (e) {
    console.error(`[email/dono] ${clienteId}:`, e?.message);
    return { ok: false, motivo: 'FALHA' };
  }
}

module.exports = { enviarAoDono, destinosDoDono };
