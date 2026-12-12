// /admin/plataforma/asaas — o admin liga a cobranca dos planos pelo CRM:
// cola a chave do Asaas, testa, ve de qual conta ela e, em qual modo esta
// (teste ou producao) e cadastra o aviso de pagamento. Ver assinatura/configAsaas.js.
//
// SEGURANCA: so ADMIN do sistema (que ja e obrigado a ter codigo em 2 etapas).
// A chave entra so no corpo do PUT/POST e NUNCA volta pela API. Salvar, testar
// com erro, desligar e cadastrar o aviso ficam na auditoria (sem a chave).

const express = require('express');
const rateLimit = require('express-rate-limit');
const { chaveDoIp } = require('../seguranca/ipCliente');
const middlewareAutenticacao = require('../middlewares/auth.middleware');
const { requerAdmin } = require('../middlewares/permissoes.middleware');
const { registrarAuditoria } = require('../seguranca/auditoria');
const config = require('../assinatura/configAsaas');

const roteador = express.Router();
roteador.use(middlewareAutenticacao);
roteador.use(requerAdmin);

// Testar e salvar batem no Asaas com uma chave digitada: limite baixo.
const limiteEscrita = rateLimit({ keyGenerator: chaveDoIp, windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas tentativas. Espere alguns minutos.' } });

function baseApi(req) {
  const host = req.get('host');
  return /^(localhost|127\.)/.test(host || '') ? `${req.protocol}://${host}` : `https://${host}`;
}

function responderErro(res, e, onde) {
  if (e instanceof config.ErroConfigAsaas) {
    return res.status(e.status).json({ erro: e.message, ...(e.campos ? { campos: e.campos } : {}), ...(e.codigo ? { codigo: e.codigo } : {}) });
  }
  console.error(`[admin/plataforma/asaas/${onde}]`, e?.message);
  return res.status(500).json({ erro: 'Não foi possível concluir. Tente de novo.' });
}

roteador.get('/', async (req, res) => {
  try {
    res.json(await config.situacao(baseApi(req)));
  } catch (e) { responderErro(res, e, 'situacao'); }
});

// Confere a chave no Asaas sem salvar. Body: { apiKey, ambiente }.
roteador.post('/testar', limiteEscrita, async (req, res) => {
  try {
    const v = config.validarEntrada(req.body || {});
    if (v.erro) return res.status(422).json({ erro: v.erro, campos: v.campos });
    const conta = await config.consultarConta({ apiKey: v.apiKey, ambiente: v.ambiente });
    res.json({ ok: true, ambiente: v.ambiente, conta });
  } catch (e) { responderErro(res, e, 'testar'); }
});

// Salva e ja passa a valer. Body: { apiKey, ambiente }.
roteador.put('/', limiteEscrita, async (req, res) => {
  try {
    const r = await config.salvar({ apiKey: req.body?.apiKey, ambiente: req.body?.ambiente, criadoPorId: req.usuario?.id || null });
    await registrarAuditoria(req, { acao: 'ASAAS_PLATAFORMA_SALVAR', alvoTipo: 'INTEGRACAO', alvoId: 'ASAAS', detalhes: { ambiente: r.ambiente, conta: r.conta?.nome || null, cpfCnpj: r.conta?.cpfCnpj || null, testeDesfeito: r.teste || null } });
    res.json(await config.situacao(baseApi(req)));
  } catch (e) { responderErro(res, e, 'salvar'); }
});

roteador.delete('/', async (req, res) => {
  try {
    await config.remover();
    await registrarAuditoria(req, { acao: 'ASAAS_PLATAFORMA_DESLIGAR', alvoTipo: 'INTEGRACAO', alvoId: 'ASAAS' });
    res.json(await config.situacao(baseApi(req)));
  } catch (e) { responderErro(res, e, 'remover'); }
});

// Nota fiscal da mensalidade (NFS-e pelo Asaas). Ver assinatura/notaFiscal.js.
roteador.get('/nota-fiscal', async (req, res) => {
  try {
    const nf = require('../assinatura/notaFiscal');
    const [cfg, conta] = await Promise.all([nf.lerConfig(), nf.situacaoConta().catch(() => null)]);
    res.json({ ...cfg, conta });
  } catch (e) { responderErro(res, e, 'nota-fiscal'); }
});

// Busca codigo de tributacao nacional (tipo=servico) ou NBS (tipo=nbs) no Asaas.
roteador.get('/nota-fiscal/codigos', async (req, res) => {
  try {
    const busca = String(req.query.busca || '').trim();
    if (busca.length < 2) return res.json([]);
    const tipo = ['nbs', 'cst', 'classificacao', 'indicador'].includes(req.query.tipo) ? req.query.tipo : 'servico';
    res.json(await require('../assinatura/asaasPlataforma').buscarCodigosFiscais(tipo, busca));
  } catch (e) { responderErro(res, e, 'nota-fiscal/codigos'); }
});

roteador.put('/nota-fiscal', limiteEscrita, async (req, res) => {
  try {
    const nf = require('../assinatura/notaFiscal');
    const anterior = await nf.lerConfig();
    const v = nf.validarConfig(req.body || {}, anterior);
    if (v.erro) return res.status(422).json({ erro: v.erro, campos: v.campos });
    const conta = await nf.situacaoConta().catch(() => null);
    if (v.config.ativo && conta?.cadastroFiscal === false) {
      return res.status(422).json({ erro: 'Falta o cadastro fiscal na conta do Asaas (Notas fiscais > Configurações). Sem ele toda nota volta com erro.', campos: [] });
    }
    if (conta?.tipoEmpresa === 'MEI' && v.config.regime !== 'MEI') {
      return res.status(422).json({ erro: 'A conta do Asaas é MEI: escolha o regime MEI.', campos: ['regime'] });
    }
    if (conta?.tipoEmpresa && conta.tipoEmpresa !== 'MEI' && v.config.regime === 'MEI') {
      return res.status(422).json({ erro: 'A conta do Asaas não é MEI: escolha o regime certo.', campos: ['regime'] });
    }
    const desconhecidos = await nf.conferirCodigos(v.config);
    if (desconhecidos.length) {
      return res.status(422).json({ erro: 'O Asaas não reconhece estes códigos (ou a classificação não é do CST informado).', campos: desconhecidos });
    }
    const salvo = await nf.salvarConfig(v.config);
    await registrarAuditoria(req, { acao: 'NOTA_FISCAL_PLATAFORMA_SALVAR', alvoTipo: 'INTEGRACAO', alvoId: 'ASAAS', detalhes: salvo });
    res.json({ ...salvo, conta });
  } catch (e) { responderErro(res, e, 'nota-fiscal/salvar'); }
});

// Cadastra (ou corrige) o aviso de pagamento na conta do Asaas.
roteador.post('/webhook', limiteEscrita, async (req, res) => {
  try {
    const r = await config.cadastrarWebhook(baseApi(req));
    await registrarAuditoria(req, { acao: 'ASAAS_PLATAFORMA_WEBHOOK', alvoTipo: 'INTEGRACAO', alvoId: 'ASAAS', detalhes: r });
    res.json(await config.situacao(baseApi(req)));
  } catch (e) { responderErro(res, e, 'webhook'); }
});

module.exports = roteador;
