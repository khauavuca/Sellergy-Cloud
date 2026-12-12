// /publico/conta — conta do cliente final (entrar com codigo pelo WhatsApp,
// dados, "Minha conta"). Montado dentro de publico.routes.js.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { chaveDoIp } = require('../seguranca/ipCliente');
const prisma = require('../prisma');
const conta = require('../clientesFinais/conta');

const roteador = express.Router();

const limitadorCodigo = rateLimit({ keyGenerator: chaveDoIp, windowMs: 10 * 60 * 1000, max: 8, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitos pedidos de código. Espere alguns minutos.' } });
const limitadorEntrar = rateLimit({ keyGenerator: chaveDoIp, windowMs: 10 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas tentativas. Espere alguns minutos.' } });
const limitador = rateLimit({ keyGenerator: chaveDoIp, windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });

function responder(res, e, onde) {
  if (e?.status && e.status < 500) return res.status(e.status).json({ erro: e.message, campos: e.campos });
  console.error(`[conta-cliente/${onde}]`, e?.message);
  return res.status(500).json({ erro: 'Algo deu errado. Tente de novo.' });
}

async function exigirSessao(req, res, next) {
  try {
    const s = await conta.lerSessaoConferida(req);
    if (!s) return res.status(401).json({ erro: 'Entre na sua conta pra continuar.', codigo: 'SEM_SESSAO' });
    req.sessaoCliente = s;
    return next();
  } catch (e) {
    console.error('[conta-cliente/sessao]', e?.message);
    return res.status(503).json({ erro: 'Não deu pra conferir sua sessão agora. Tente de novo.' });
  }
}

// POST /publico/conta/codigo { telefone, slug } — manda o codigo pelo WhatsApp da loja/agenda aberta.
roteador.post('/codigo', limitadorCodigo, async (req, res) => {
  try {
    const slug = String(req.body?.slug || '');
    if (!/^[a-z0-9-]{3,60}$/.test(slug)) return res.status(422).json({ erro: 'Loja inválida.' });
    const negocio = await prisma.cliente.findUnique({ where: { slugPublico: slug }, select: { id: true, nome: true, brandNome: true, status: true } });
    if (!negocio || negocio.status !== 'ACTIVE') return res.status(404).json({ erro: 'Loja indisponível.' });
    // Teto por negocio: ninguem usa o WhatsApp do lojista pra disparar
    // codigo pra uma lista de numeros (seguranca/tetoNegocio.js).
    const { cabeNoTeto, TETO_CODIGOS_HORA } = require('../seguranca/tetoNegocio');
    if (!cabeNoTeto('codigo', negocio.id, TETO_CODIGOS_HORA)) {
      console.warn(`[conta-cliente/codigo] teto de codigos por hora atingido (cliente=${negocio.id}).`);
      return res.status(429).json({ erro: 'Muitos pedidos de código agora. Tente de novo daqui a pouco.' });
    }
    const r = await conta.pedirCodigo({ telefone: req.body?.telefone, clienteId: negocio.id, nomeNegocio: (negocio.brandNome || negocio.nome || '').trim() });
    return res.json(r);
  } catch (e) {
    return responder(res, e, 'codigo');
  }
});

/** Negocio de onde a pessoa veio (pra virar contato dele). Nulo se nao achar. */
async function clienteDoSlug(slug) {
  const s = String(slug || '');
  if (!/^[a-z0-9-]{3,60}$/.test(s)) return null;
  const negocio = await prisma.cliente.findUnique({ where: { slugPublico: s }, select: { id: true, status: true } });
  return negocio?.status === 'ACTIVE' ? negocio.id : null;
}

// POST /publico/conta/situacao { telefone } -> { temConta }
roteador.post('/situacao', limitadorEntrar, async (req, res) => {
  try {
    return res.json(await conta.situacao(req.body?.telefone));
  } catch (e) {
    return responder(res, e, 'situacao');
  }
});

// POST /publico/conta/login { telefone, senha, slug }
roteador.post('/login', limitadorEntrar, async (req, res) => {
  try {
    const clienteId = await clienteDoSlug(req.body?.slug);
    return res.json(await conta.entrarComSenha({ telefone: req.body?.telefone, senha: req.body?.senha, clienteId }));
  } catch (e) {
    return responder(res, e, 'login');
  }
});

// POST /publico/conta/cadastrar { telefone, codigo, nome, email, dataNascimento?, senha, slug }
roteador.post('/cadastrar', limitadorEntrar, async (req, res) => {
  try {
    const b = req.body || {};
    const clienteId = await clienteDoSlug(b.slug);
    return res.json(await conta.cadastrar({ telefone: b.telefone, codigo: b.codigo, nome: b.nome, email: b.email, dataNascimento: b.dataNascimento, senha: b.senha, clienteId }));
  } catch (e) {
    return responder(res, e, 'cadastrar');
  }
});

roteador.put('/enderecos', limitador, exigirSessao, async (req, res) => {
  try {
    return res.json(await conta.salvarEnderecos(req.sessaoCliente, req.body?.enderecos));
  } catch (e) {
    return responder(res, e, 'enderecos');
  }
});

// POST /publico/conta/entrar { telefone, codigo } — so com o codigo (esqueci a senha)
roteador.post('/entrar', limitadorEntrar, async (req, res) => {
  try {
    const clienteId = await clienteDoSlug(req.body?.slug);
    return res.json(await conta.entrar({ telefone: req.body?.telefone, codigo: req.body?.codigo, clienteId }));
  } catch (e) {
    return responder(res, e, 'entrar');
  }
});

// POST /publico/conta/renovar { slug } -> { token, conta } (prazo recomeca; capta na loja)
roteador.post('/renovar', limitador, exigirSessao, async (req, res) => {
  try {
    const clienteId = await clienteDoSlug(req.body?.slug);
    return res.json(await conta.renovarSessao(req.sessaoCliente, clienteId));
  } catch (e) {
    return responder(res, e, 'renovar');
  }
});

roteador.get('/eu', limitador, exigirSessao, async (req, res) => {
  try {
    return res.json(await conta.minhaConta(req.sessaoCliente));
  } catch (e) {
    return responder(res, e, 'eu');
  }
});

roteador.put('/eu', limitador, exigirSessao, async (req, res) => {
  try {
    return res.json(await conta.salvarPerfil(req.sessaoCliente, req.body || {}));
  } catch (e) {
    return responder(res, e, 'salvar');
  }
});

roteador.get('/resumo', limitador, exigirSessao, async (req, res) => {
  try {
    return res.json(await conta.resumo(req.sessaoCliente));
  } catch (e) {
    return responder(res, e, 'resumo');
  }
});

// Cancelar a compra de um pacote pago pelo site (ate 24 h do pagamento).
roteador.post('/pacotes/:id/cancelar', limitadorEntrar, exigirSessao, async (req, res) => {
  try {
    return res.json(await conta.cancelarPacote(req.sessaoCliente, req.params.id));
  } catch (e) {
    return responder(res, e, 'pacote/cancelar');
  }
});

module.exports = roteador;
