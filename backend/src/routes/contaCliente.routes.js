// /publico/conta — conta do cliente final (entrar com codigo pelo WhatsApp,
// dados, "Minha conta"). Montado dentro de publico.routes.js.
const express = require('express');
const rateLimit = require('express-rate-limit');
const prisma = require('../prisma');
const conta = require('../clientesFinais/conta');

const roteador = express.Router();

const limitadorCodigo = rateLimit({ windowMs: 10 * 60 * 1000, max: 8, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitos pedidos de código. Espere alguns minutos.' } });
const limitadorEntrar = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas tentativas. Espere alguns minutos.' } });
const limitador = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });

function responder(res, e, onde) {
  if (e?.status && e.status < 500) return res.status(e.status).json({ erro: e.message, campos: e.campos });
  console.error(`[conta-cliente/${onde}]`, e?.message);
  return res.status(500).json({ erro: 'Algo deu errado. Tente de novo.' });
}

function exigirSessao(req, res, next) {
  const s = conta.lerSessao(req);
  if (!s) return res.status(401).json({ erro: 'Entre na sua conta pra continuar.', codigo: 'SEM_SESSAO' });
  req.sessaoCliente = s;
  return next();
}

// POST /publico/conta/codigo { telefone, slug } — manda o codigo pelo WhatsApp da loja/agenda aberta.
roteador.post('/codigo', limitadorCodigo, async (req, res) => {
  try {
    const slug = String(req.body?.slug || '');
    if (!/^[a-z0-9-]{3,60}$/.test(slug)) return res.status(422).json({ erro: 'Loja inválida.' });
    const negocio = await prisma.cliente.findUnique({ where: { slugPublico: slug }, select: { id: true, nome: true, brandNome: true, status: true } });
    if (!negocio || negocio.status !== 'ACTIVE') return res.status(404).json({ erro: 'Loja indisponível.' });
    const r = await conta.pedirCodigo({ telefone: req.body?.telefone, clienteId: negocio.id, nomeNegocio: (negocio.brandNome || negocio.nome || '').trim() });
    return res.json(r);
  } catch (e) {
    return responder(res, e, 'codigo');
  }
});

// POST /publico/conta/entrar { telefone, codigo }
roteador.post('/entrar', limitadorEntrar, async (req, res) => {
  try {
    const slug = String(req.body?.slug || '');
    const negocio = /^[a-z0-9-]{3,60}$/.test(slug)
      ? await prisma.cliente.findUnique({ where: { slugPublico: slug }, select: { id: true, status: true } })
      : null;
    const clienteId = negocio?.status === 'ACTIVE' ? negocio.id : null;
    return res.json(await conta.entrar({ telefone: req.body?.telefone, codigo: req.body?.codigo, clienteId }));
  } catch (e) {
    return responder(res, e, 'entrar');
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

module.exports = roteador;
