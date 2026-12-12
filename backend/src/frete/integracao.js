// Conta do lojista no Melhor Envio: guarda os tokens OAuth2 CIFRADOS (chave
// derivada por tenant, dominio proprio) e entrega um access token valido na
// hora do uso, renovando antes de vencer.
//
// Regras de seguranca:
//   - token em claro so existe em memoria, durante a chamada; nunca e logado,
//     nunca volta numa resposta de API, nunca vai pro navegador;
//   - o refresh e serializado por tenant (duas abas nao queimam o refresh
//     token uma da outra);
//   - falha ao renovar (lojista revogou o acesso) marca RECONECTAR e a loja
//     para de oferecer transportadora, em vez de quebrar o checkout.
const prisma = require('../prisma');
const { cifrar, decifrar } = require('../cripto/cofre');
const me = require('../adapters/frete/melhorEnvio');

const PROVEDOR = 'MELHOR_ENVIO';
const SALT = 'sellergy-frete-oauth-v1';
// Renova quando falta menos que isso (o access token vale 30 dias).
const FOLGA_MS = 3 * 24 * 3600 * 1000;

const renovando = new Map(); // clienteId -> Promise

class ErroFrete extends Error {
  constructor(mensagem, { status = 422, codigo = 'FRETE_ERRO', extra } = {}) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
    if (extra) this.extra = extra;
  }
}

function cifrarTokens(clienteId, tokens) {
  const r = cifrar({ salt: SALT, clienteId, texto: JSON.stringify({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }) });
  return { dadosCifrados: r.conteudoCifrado, iv: r.iv, tag: r.tag, versaoChave: r.versaoChave };
}

function decifrarTokens(registro) {
  const json = decifrar({
    salt: SALT,
    clienteId: registro.clienteId,
    registro: { conteudoCifrado: registro.dadosCifrados, iv: registro.iv, tag: registro.tag, versaoChave: registro.versaoChave },
  });
  return JSON.parse(json);
}

/** Grava (ou troca) a conta do tenant. `tokens` = { accessToken, refreshToken, expiraEm }. */
async function salvarConta(clienteId, tokens, { usuarioId = null, conta = null } = {}) {
  const dados = {
    ...cifrarTokens(clienteId, tokens),
    expiraEm: tokens.expiraEm,
    status: 'ATIVA',
    ...(conta ? { contaNome: conta.nome || null, contaEmail: conta.email || null } : {}),
    ...(usuarioId ? { conectadoPorId: usuarioId } : {}),
  };
  return prisma.integracaoFrete.upsert({
    where: { clienteId_provedor: { clienteId, provedor: PROVEDOR } },
    create: { clienteId, provedor: PROVEDOR, ...dados },
    update: dados,
  });
}

/** Resumo SEM segredo, pra tela de configuracao. */
async function statusConta(clienteId) {
  const r = await prisma.integracaoFrete.findUnique({
    where: { clienteId_provedor: { clienteId, provedor: PROVEDOR } },
    select: { status: true, contaNome: true, contaEmail: true, criadoEm: true },
  });
  if (!r) return { conectada: false, reconectar: false };
  return { conectada: r.status === 'ATIVA', reconectar: r.status !== 'ATIVA', contaNome: r.contaNome, contaEmail: r.contaEmail, desde: r.criadoEm };
}

async function contaAtiva(clienteId) {
  const r = await prisma.integracaoFrete.findUnique({ where: { clienteId_provedor: { clienteId, provedor: PROVEDOR } }, select: { status: true } });
  return r?.status === 'ATIVA';
}

async function renovar(registro) {
  const { refreshToken } = decifrarTokens(registro);
  try {
    const novos = await me.renovarToken(refreshToken);
    await salvarConta(registro.clienteId, novos);
    return novos.accessToken;
  } catch (e) {
    // 400/401 = refresh recusado (revogado ou vencido): precisa reconectar.
    // Erro de rede/5xx NAO desliga a conta: o token atual ainda pode valer.
    if (e?.status === 400 || e?.status === 401) {
      await prisma.integracaoFrete.update({ where: { id: registro.id }, data: { status: 'RECONECTAR' } }).catch(() => {});
      throw new ErroFrete('A conexão com o Melhor Envio venceu. Conecte a conta de novo em Loja online › Entrega.', { status: 409, codigo: 'FRETE_RECONECTAR' });
    }
    if (registro.expiraEm.getTime() > Date.now()) return decifrarTokens(registro).accessToken;
    throw e;
  }
}

/**
 * Access token valido do tenant (renova se esta perto de vencer).
 * @throws {ErroFrete} FRETE_SEM_CONTA | FRETE_RECONECTAR
 */
async function tokenDoTenant(clienteId) {
  const registro = await prisma.integracaoFrete.findUnique({ where: { clienteId_provedor: { clienteId, provedor: PROVEDOR } } });
  if (!registro) throw new ErroFrete('Conecte sua conta do Melhor Envio em Loja online › Entrega.', { status: 409, codigo: 'FRETE_SEM_CONTA' });
  if (registro.status !== 'ATIVA') throw new ErroFrete('A conexão com o Melhor Envio venceu. Conecte a conta de novo em Loja online › Entrega.', { status: 409, codigo: 'FRETE_RECONECTAR' });
  if (registro.expiraEm.getTime() - Date.now() > FOLGA_MS) return decifrarTokens(registro).accessToken;
  if (!renovando.has(clienteId)) {
    renovando.set(clienteId, renovar(registro).finally(() => renovando.delete(clienteId)));
  }
  return renovando.get(clienteId);
}

/** O provedor recusou o token no meio do uso (revogado): pede reconexao. */
async function marcarReconectar(clienteId) {
  await prisma.integracaoFrete.updateMany({ where: { clienteId, provedor: PROVEDOR }, data: { status: 'RECONECTAR' } }).catch(() => {});
}

/** Desconecta: apaga os tokens do banco (nao ha como "desligar" guardando o segredo). */
async function desconectar(clienteId) {
  await prisma.integracaoFrete.deleteMany({ where: { clienteId, provedor: PROVEDOR } });
}

module.exports = {
  PROVEDOR, ErroFrete, salvarConta, statusConta, contaAtiva, tokenDoTenant, marcarReconectar, desconectar,
  _internos: { cifrarTokens, decifrarTokens, FOLGA_MS },
};
