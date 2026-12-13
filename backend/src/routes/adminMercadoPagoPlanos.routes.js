// /admin/plataforma/mercado-pago-planos — o admin liga a cobranca dos planos
// por Pix do Mercado Pago: cola a chave da conta da Sellergy, ve de quem ela
// e, liga ou desliga. Ver assinatura/mercadoPagoPlanos.js.
//
// SEGURANCA: so ADMIN do sistema. A chave entra so no corpo do PUT e NUNCA
// volta pela API. Salvar, ligar/desligar e remover ficam na auditoria.

const express = require('express');
const rateLimit = require('express-rate-limit');
const { chaveDoIp } = require('../seguranca/ipCliente');
const middlewareAutenticacao = require('../middlewares/auth.middleware');
const { requerAdmin } = require('../middlewares/permissoes.middleware');
const { registrarAuditoria } = require('../seguranca/auditoria');
const mp = require('../assinatura/mercadoPagoPlanos');
const asaas = require('../assinatura/asaasPlataforma');

const roteador = express.Router();
roteador.use(middlewareAutenticacao);
roteador.use(requerAdmin);

// Salvar bate no Mercado Pago com uma chave digitada: limite baixo.
const limiteEscrita = rateLimit({ keyGenerator: chaveDoIp, windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas tentativas. Aguarde alguns minutos.' } });

function responderErro(res, e, onde) {
  if (e instanceof mp.ErroMercadoPagoPlanos) return res.status(e.status).json({ erro: e.message, ...(e.campos ? { campos: e.campos } : {}) });
  console.error(`[admin/plataforma/mercado-pago-planos/${onde}]`, e?.message);
  return res.status(500).json({ erro: 'Não foi possível concluir. Tente de novo.' });
}

// O que o CRM mostra: situacao + se o Asaas tambem esta com chave (pra explicar quem cobra).
const resposta = () => ({ ...mp.situacao(), asaasAtivo: asaas.ativo() });

roteador.get('/', async (req, res) => {
  try {
    await mp.carregar();
    res.json(resposta());
  } catch (e) { responderErro(res, e, 'situacao'); }
});

// Salva a chave e ja passa a valer. Body: { accessToken, publicKey?, ligado? }.
roteador.put('/', limiteEscrita, async (req, res) => {
  try {
    const r = await mp.salvar({ accessToken: req.body?.accessToken, publicKey: req.body?.publicKey ?? null, ligar: req.body?.ligado !== false, criadoPorId: req.usuario?.id || null });
    await registrarAuditoria(req, { acao: 'MP_PLANOS_SALVAR', alvoTipo: 'INTEGRACAO', alvoId: 'MERCADO_PAGO_PLANOS', detalhes: { ligado: r.ligado, conta: r.conta?.nome || null } });
    res.json(resposta());
  } catch (e) { responderErro(res, e, 'salvar'); }
});

// Public Key (abre os campos do cartao no navegador do cliente). Body:
// { publicKey: string } salva; { publicKey: null } tira (volta a ser so Pix).
roteador.put('/chave-publica', limiteEscrita, async (req, res) => {
  try {
    const valor = req.body?.publicKey;
    if (valor !== null && typeof valor !== 'string') return res.status(422).json({ erro: 'Cole a Public Key do Mercado Pago.', campos: ['publicKey'] });
    const r = await mp.salvarChavePublica(valor, { criadoPorId: req.usuario?.id || null });
    await registrarAuditoria(req, { acao: r.cartao ? 'MP_PLANOS_CARTAO_LIGAR' : 'MP_PLANOS_CARTAO_DESLIGAR', alvoTipo: 'INTEGRACAO', alvoId: 'MERCADO_PAGO_PLANOS' });
    res.json(resposta());
  } catch (e) { responderErro(res, e, 'chave-publica'); }
});

// Liga ou desliga sem trocar a chave. Body: { ligado: boolean }.
roteador.post('/ligado', limiteEscrita, async (req, res) => {
  try {
    if (typeof req.body?.ligado !== 'boolean') return res.status(422).json({ erro: 'Informe ligado: true ou false.' });
    const r = await mp.definirLigado(req.body.ligado, { criadoPorId: req.usuario?.id || null });
    await registrarAuditoria(req, { acao: r.ligado ? 'MP_PLANOS_LIGAR' : 'MP_PLANOS_DESLIGAR', alvoTipo: 'INTEGRACAO', alvoId: 'MERCADO_PAGO_PLANOS' });
    res.json(resposta());
  } catch (e) { responderErro(res, e, 'ligado'); }
});

roteador.delete('/', async (req, res) => {
  try {
    await mp.remover();
    await registrarAuditoria(req, { acao: 'MP_PLANOS_REMOVER', alvoTipo: 'INTEGRACAO', alvoId: 'MERCADO_PAGO_PLANOS' });
    res.json(resposta());
  } catch (e) { responderErro(res, e, 'remover'); }
});

module.exports = roteador;
