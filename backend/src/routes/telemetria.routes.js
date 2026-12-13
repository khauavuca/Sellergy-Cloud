// Uso e erros de cada loja, enviados pelo navegador do cliente.
// Montado em /telemetria (src/index.js).
//
//   POST /telemetria/uso  { itens: [{ t, a, b?, n?, s? }] }  -> 204
//
// Nunca devolve erro: telemetria nao pode atrapalhar quem esta usando. Sem
// checagem de modulo nem de assinatura (conta em modo leitura tambem conta).
// Admin do Sellergy e ignorado: o uso que interessa e o do cliente.

const express = require('express');
const rateLimit = require('express-rate-limit');
const middlewareAutenticacao = require('../middlewares/auth.middleware');
const { requerTenant, ehAdmin } = require('../middlewares/permissoes.middleware');
const { registrar } = require('../telemetria/uso');

const roteador = express.Router();
roteador.use(middlewareAutenticacao);
roteador.use(requerTenant);

const limite = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: (req) => `uso:${req.usuario?.id || req.usuario?.clienteId || 'x'}`,
  standardHeaders: false,
  legacyHeaders: false,
  handler: (req, res) => res.status(204).end(),
});

roteador.post('/uso', limite, async (req, res) => {
  res.status(204).end();
  try {
    if (ehAdmin(req.usuario) || !req.usuario?.clienteId) return;
    await registrar(req.usuario.clienteId, req.body?.itens);
  } catch (e) {
    console.error('[telemetria/uso]', e?.message);
  }
});

module.exports = roteador;
