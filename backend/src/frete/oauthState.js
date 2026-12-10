// "state" do OAuth2 do Melhor Envio: prova que a volta da autorizacao e do
// MESMO usuario que clicou em conectar (anti-CSRF: sem isso um atacante
// ligaria a conta dele na loja da vitima). Assinado com HMAC (chave derivada
// da master key, dominio proprio), vale 10 minutos e carrega tenant + usuario;
// na volta, o backend confere com a sessao logada. PURO (fora a master key).
const crypto = require('crypto');

const VALIDADE_MS = 10 * 60 * 1000;
const SALT = 'sellergy-frete-oauth-state-v1';

function chave() {
  const raw = process.env.MENSAGENS_MASTER_KEY;
  if (!raw) throw new Error('MENSAGENS_MASTER_KEY nao configurada.');
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(raw, 'base64'), SALT, 'state', 32));
}

const assinar = (corpo) => crypto.createHmac('sha256', chave()).update(corpo).digest('base64url');

function criarState({ clienteId, usuarioId, agora = Date.now() }) {
  if (!clienteId || !usuarioId) throw new Error('state sem tenant/usuario.');
  const corpo = Buffer.from(JSON.stringify({ c: clienteId, u: usuarioId, e: agora + VALIDADE_MS, n: crypto.randomBytes(9).toString('base64url') })).toString('base64url');
  return `${corpo}.${assinar(corpo)}`;
}

/** true so se a assinatura bate, nao venceu e e do mesmo tenant + usuario. */
function conferirState(state, { clienteId, usuarioId, agora = Date.now() }) {
  if (typeof state !== 'string' || state.length > 600) return false;
  const [corpo, mac, sobra] = state.split('.');
  if (!corpo || !mac || sobra !== undefined) return false;
  const esperado = Buffer.from(assinar(corpo));
  const recebido = Buffer.from(mac);
  if (esperado.length !== recebido.length || !crypto.timingSafeEqual(esperado, recebido)) return false;
  try {
    const d = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'));
    return d.c === clienteId && d.u === usuarioId && Number(d.e) > agora;
  } catch {
    return false;
  }
}

module.exports = { criarState, conferirState, VALIDADE_MS };
