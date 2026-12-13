// Prova do aceite dos Termos de uso e da Politica de privacidade: quem, quando,
// qual versao, de onde e em que momento (ex.: ao contratar o plano). A tabela
// so recebe linhas novas; nada e alterado nem apagado por aqui.
const prisma = require('../prisma');
const { VERSAO_TERMOS } = require('./versao');

/** Dados da prova a partir da requisicao. PURA. */
function dadosDoAceite({ clienteId, usuarioId, contexto, detalhe, ip, userAgent }) {
  return {
    clienteId,
    usuarioId: usuarioId || null,
    contexto,
    versaoTermos: VERSAO_TERMOS,
    detalhe: detalhe || undefined,
    ip: ip ? String(ip).slice(0, 64) : null,
    userAgent: userAgent ? String(userAgent).slice(0, 300) : null,
  };
}

async function registrarAceite({ req, contexto, detalhe }) {
  const data = dadosDoAceite({
    clienteId: req.usuario.clienteId, usuarioId: req.usuario.id, contexto, detalhe,
    ip: req.ip, userAgent: req.headers?.['user-agent'],
  });
  const agora = new Date();
  const [aceite] = await prisma.$transaction([
    prisma.aceiteTermos.create({ data }),
    ...(data.usuarioId ? [prisma.usuario.updateMany({ where: { id: data.usuarioId, clienteId: data.clienteId }, data: { termosAceitosEm: agora, versaoTermos: VERSAO_TERMOS } })] : []),
  ]);
  return aceite;
}

module.exports = { registrarAceite, dadosDoAceite };
