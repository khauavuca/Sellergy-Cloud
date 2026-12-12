// Transportadoras da loja online (Melhor Envio). Montado em /frete.
//
//   GET    /frete/melhor-envio            -> situacao da conta, opcoes da loja, transportadoras e saldo
//   POST   /frete/melhor-envio/conectar   -> URL de autorizacao (OAuth2) com state assinado
//   POST   /frete/melhor-envio/concluir   -> troca o code pelo acesso e guarda cifrado
//   PUT    /frete/melhor-envio/config     -> servicos ligados, remetente, pacote padrao
//   DELETE /frete/melhor-envio            -> desconecta (apaga os tokens)
//
// Conectar, configurar e desconectar: so dono/administrador. O token do
// lojista NUNCA aparece em resposta nenhuma daqui.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { chaveDoIp } = require('../seguranca/ipCliente');
const prisma = require('../prisma');
const { Prisma } = require('@prisma/client');
const middlewareAutenticacao = require('../middlewares/auth.middleware');
const { requerTenant, requerModuloLiberado, requerPermissao, requerPapelPrivilegiado } = require('../middlewares/permissoes.middleware');
const { exigirRecurso } = require('../planos/recursos');
const me = require('../adapters/frete/melhorEnvio');
const { ambiente } = require('../frete/ambiente');
const { criarState, conferirState } = require('../frete/oauthState');
const { ErroFrete, salvarConta, statusConta, tokenDoTenant, desconectar } = require('../frete/integracao');
const { normalizarEnvioConfig } = require('../frete/envioConfig');
const { transportadoras } = require('../frete/servicos');

const roteador = express.Router();
roteador.use(middlewareAutenticacao);
roteador.use(requerTenant);
roteador.use((req, res, next) => (req.usuario?.clienteId ? next() : res.status(403).json({ erro: 'Acesso negado: usuario sem tenant.' })));
roteador.use(requerModuloLiberado('VENDAS'));
roteador.use(exigirRecurso('catalogoOnline'));

// Troca de code e pouca coisa por usuario: freia tentativa de adivinhar/repetir.
const limitadorOauth = rateLimit({ keyGenerator: chaveDoIp, windowMs: 10 * 60 * 1000, max: 15, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas tentativas. Tente de novo em alguns minutos.' } });

function responderErro(res, e, contexto) {
  if (e instanceof ErroFrete) return res.status(e.status).json({ erro: e.message, codigo: e.codigo, ...(e.extra || {}) });
  if (e instanceof me.ErroMelhorEnvio) return res.status(409).json({ erro: e.message, codigo: 'MELHOR_ENVIO' });
  console.error(`[frete/${contexto}]`, e?.message);
  return res.status(500).json({ erro: 'Não deu pra concluir agora. Tente de novo.' });
}

async function lerTudo(clienteId) {
  const amb = ambiente();
  const [conta, config, lista] = await Promise.all([
    statusConta(clienteId),
    prisma.configuracaoCatalogo.findUnique({ where: { clienteId }, select: { envioConfig: true } }),
    amb.configurado ? transportadoras() : [],
  ]);
  let saldo = null;
  if (conta.conectada) {
    saldo = await tokenDoTenant(clienteId).then((t) => me.saldo(t)).catch(() => null);
  }
  return {
    disponivel: amb.configurado,
    teste: amb.sandbox,
    conta: conta.conectada || conta.reconectar ? { ...conta, saldo } : { conectada: false, reconectar: false },
    config: config?.envioConfig || null,
    transportadoras: lista,
  };
}

roteador.get('/melhor-envio', requerPermissao('VENDAS', 'visualizar'), async (req, res) => {
  try {
    res.json(await lerTudo(req.usuario.clienteId));
  } catch (e) {
    responderErro(res, e, 'ler');
  }
});

roteador.post('/melhor-envio/conectar', requerPapelPrivilegiado, limitadorOauth, (req, res) => {
  try {
    if (!ambiente().configurado) return res.status(409).json({ erro: 'A integração com o Melhor Envio ainda não está ligada nesta instalação.', codigo: 'FRETE_INDISPONIVEL' });
    const state = criarState({ clienteId: req.usuario.clienteId, usuarioId: req.usuario.id });
    res.json({ url: me.urlAutorizacao(state) });
  } catch (e) {
    responderErro(res, e, 'conectar');
  }
});

roteador.post('/melhor-envio/concluir', requerPapelPrivilegiado, limitadorOauth, async (req, res) => {
  try {
    const { code, state } = req.body || {};
    if (!ambiente().configurado) return res.status(409).json({ erro: 'A integração com o Melhor Envio ainda não está ligada nesta instalação.', codigo: 'FRETE_INDISPONIVEL' });
    // O state prova que quem volta e o mesmo usuario/loja que pediu a conexao.
    if (!conferirState(state, { clienteId: req.usuario.clienteId, usuarioId: req.usuario.id })) {
      return res.status(400).json({ erro: 'Esse pedido de conexão venceu ou não é desta conta. Clique em Conectar de novo.', codigo: 'STATE_INVALIDO' });
    }
    if (typeof code !== 'string' || code.length < 10 || code.length > 2000) return res.status(400).json({ erro: 'Autorização inválida. Clique em Conectar de novo.', codigo: 'CODE_INVALIDO' });
    let tokens;
    try {
      tokens = await me.trocarCodigo(code);
    } catch (e) {
      return res.status(409).json({ erro: 'O Melhor Envio não confirmou a autorização. Clique em Conectar de novo.', codigo: 'CODE_RECUSADO' });
    }
    const conta = await me.dadosDaConta(tokens.accessToken).catch(() => null);
    await salvarConta(req.usuario.clienteId, tokens, { usuarioId: req.usuario.id, conta });
    res.json(await lerTudo(req.usuario.clienteId));
  } catch (e) {
    responderErro(res, e, 'concluir');
  }
});

roteador.put('/melhor-envio/config', requerPapelPrivilegiado, async (req, res) => {
  try {
    const clienteId = req.usuario.clienteId;
    const r = normalizarEnvioConfig(req.body);
    if (r.erro) return res.status(422).json({ erro: r.erro, campo: r.campo });
    // So servico que existe no catalogo do provedor.
    const validos = new Set((await transportadoras()).flatMap((t) => t.servicos.map((s) => s.id)));
    if (validos.size) r.config.servicos = r.config.servicos.filter((id) => validos.has(id));
    await prisma.configuracaoCatalogo.upsert({
      where: { clienteId },
      create: { clienteId, envioConfig: r.config },
      update: { envioConfig: r.config ?? Prisma.DbNull },
    });
    res.json(await lerTudo(clienteId));
  } catch (e) {
    responderErro(res, e, 'config');
  }
});

roteador.delete('/melhor-envio', requerPapelPrivilegiado, async (req, res) => {
  try {
    await desconectar(req.usuario.clienteId);
    res.json(await lerTudo(req.usuario.clienteId));
  } catch (e) {
    responderErro(res, e, 'desconectar');
  }
});

module.exports = roteador;
