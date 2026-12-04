// Chave do provedor de pagamento cadastrada pelo PROPRIO cliente (tela Pagamentos).
// O Pix cai na conta de quem e dono da chave, entao quem cola e o dono da loja
// (rota com papel privilegiado). A chave vai cifrada pro cofre; nunca volta pra tela.

const prisma = require('../prisma');
const { cifrarPayload, decifrarPayload } = require('../cripto/cofreCredenciais');
const { validarPayload, SCHEMA_POR_TIPO } = require('../credenciaisCore');
const { TIPO_CREDENCIAL_POR_PROVEDOR } = require('../adapters/pagamento');
const { fetchComRetentativa } = require('../utils/httpSeguro');

const NOME_PROVEDOR = { MERCADO_PAGO: 'Mercado Pago', ASAAS: 'Asaas', PAGARME: 'Pagar.me' };

/** Regra pura: monta o payload do cofre a partir do que a tela mandou. */
function montarPayload(provedor, chave, segredoWebhook) {
  const tipo = TIPO_CREDENCIAL_POR_PROVEDOR[provedor];
  if (!tipo) return { erro: 'Provedor invalido.' };
  const campo = SCHEMA_POR_TIPO[tipo].obrigatorios[0];
  const limpa = String(chave || '').trim();
  if (!limpa) return { erro: 'Cole a chave do provedor.' };
  if (/\s/.test(limpa)) return { erro: 'A chave nao pode ter espacos no meio. Copie de novo do painel do provedor.' };
  const payload = { [campo]: limpa };
  const segredo = String(segredoWebhook || '').trim();
  if (segredo) payload.webhookSecret = segredo;
  const valid = validarPayload(tipo, payload);
  if (valid.erro) return { erro: valid.erro };
  return { tipo, payload };
}

/** Regra pura: a chave do Mercado Pago tem cara de Access Token? */
function avisoFormatoMercadoPago(chave) {
  if (/^APP_USR-/.test(chave) || /^TEST-/.test(chave)) return null;
  return 'Essa nao parece o Access Token do Mercado Pago. Use o "Access Token" (comeca com APP_USR-), nao a Public Key nem o Client Secret.';
}

/**
 * Confere a chave no proprio provedor antes de gravar. Hoje so o Mercado Pago
 * (GET /users/me). Devolve { ok } ou { ok:false, erro } com a mensagem pro dono.
 */
async function testarChave(provedor, payload) {
  if (provedor !== 'MERCADO_PAGO') return { ok: true };
  const token = payload.accessToken;
  const aviso = avisoFormatoMercadoPago(token);
  if (aviso) return { ok: false, erro: aviso };
  let resp;
  try {
    resp = await fetchComRetentativa('https://api.mercadopago.com/users/me', {
      method: 'GET', headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    return { ok: true, semConferir: true }; // MP fora do ar: grava e a cobranca mostra o erro real
  }
  if (resp.ok) {
    const conta = await resp.json().catch(() => ({}));
    return { ok: true, conta: conta?.nickname || conta?.email || null, teste: /^TEST-/.test(token) };
  }
  if (resp.status === 401 || resp.status === 403) {
    return { ok: false, erro: 'O Mercado Pago recusou essa chave (nao autorizada). Confira se copiou o Access Token de producao inteiro, da aplicacao certa.' };
  }
  return { ok: true, semConferir: true };
}

/** Cria ou troca a credencial do tipo do provedor desse cliente. Devolve o id. */
async function gravarChave({ clienteId, provedor, tipo, payload, usuarioId }) {
  const cifrado = cifrarPayload(clienteId, payload);
  const dados = {
    dadosCifrados: cifrado.conteudoCifrado,
    iv: cifrado.iv,
    tag: cifrado.tag,
    versaoChave: cifrado.versaoChave,
  };
  const existente = await prisma.credencial.findFirst({
    where: { clienteId, tipo }, orderBy: { criadoEm: 'desc' }, select: { id: true },
  });
  if (existente) {
    await prisma.credencial.update({ where: { id: existente.id }, data: dados });
    return existente.id;
  }
  const nova = await prisma.credencial.create({
    data: { clienteId, tipo, nome: NOME_PROVEDOR[provedor] || provedor, criadoPorId: usuarioId || null, ...dados },
    select: { id: true },
  });
  return nova.id;
}

/** Regra pura: mostra so o comeco e o fim da chave (APP_USR-12•••••abcd). */
function mascararChave(chave) {
  const c = String(chave || '');
  if (!c) return null;
  if (c.length <= 12) return `••••••${c.slice(-2)}`;
  return `${c.slice(0, 10)}••••••${c.slice(-4)}`;
}

/** { MERCADO_PAGO: 'APP_USR-12••••••abcd', ... } das chaves que o cliente ja salvou. */
async function chavesMascaradas(clienteId) {
  const tipos = Object.values(TIPO_CREDENCIAL_POR_PROVEDOR);
  const linhas = await prisma.credencial.findMany({
    where: { clienteId, tipo: { in: tipos } }, orderBy: { criadoEm: 'desc' },
  });
  const saida = {};
  for (const [provedor, tipo] of Object.entries(TIPO_CREDENCIAL_POR_PROVEDOR)) {
    const linha = linhas.find((l) => l.tipo === tipo);
    if (!linha || saida[provedor]) continue;
    try {
      const dados = decifrarPayload(clienteId, linha);
      const campo = SCHEMA_POR_TIPO[tipo].obrigatorios[0];
      saida[provedor] = mascararChave(dados?.[campo]) || '••••••';
    } catch {
      saida[provedor] = '••••••';
    }
  }
  return saida;
}

module.exports = { montarPayload, avisoFormatoMercadoPago, testarChave, gravarChave, mascararChave, chavesMascaradas };
