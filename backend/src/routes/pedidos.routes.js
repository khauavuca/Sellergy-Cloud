// Pedidos do catalogo online e venda pelo WhatsApp.
// Montado em /pedidos (src/index.js). Frente B da fase 2.
//
//   GET  /pedidos                   -> quadro (abertos + entregues/cancelados dos ultimos 7 dias)
//   GET  /pedidos/loja              -> configuracao da loja online + link
//   PUT  /pedidos/loja              -> liga/desliga e configura (dono/administrador)
//   GET  /pedidos/produtos?busca=   -> produtos pra montar pedido na mao
//   GET  /pedidos/clientes?busca=   -> clientes (leads) pra montar pedido na mao
//   POST /pedidos                   -> "Vender pelo WhatsApp": cria (origem WHATSAPP) e manda a cobranca
//   GET  /pedidos/:id               -> detalhe
//   POST /pedidos/:id/aceitar       -> cria a cobranca (Pix/link) e manda no WhatsApp
//   POST /pedidos/:id/reenviar      -> manda a cobranca de novo (gera outra se a anterior caiu)
//   POST /pedidos/:id/pago          -> marcar como pago na mao (dinheiro na retirada) -> registra a venda
//   POST /pedidos/:id/entregar      -> entregue / retirado
//   POST /pedidos/:id/cancelar      -> cancela (so antes de pagar)
//
// Gating: modulo VENDAS + recurso de plano catalogoOnline + permissao de VENDAS.

const express = require('express');
const { normalizarFaixas, geocodificar } = require('../pedidos/frete');
const { normalizarRegioes } = require('../pedidos/freteRegioes');
const prisma = require('../prisma');
const { Prisma } = require('@prisma/client');
const { paraNumero, lerDinheiro } = require('../utils/numero');
const middlewareAutenticacao = require('../middlewares/auth.middleware');
const {
  requerTenant, requerModuloLiberado, requerPermissao, requerPapelPrivilegiado,
} = require('../middlewares/permissoes.middleware');
const { exigirRecurso } = require('../planos/recursos');
const {
  criarPedido, aceitarECobrar, marcarComoPago, entregar, cancelar, pedidoDoTenant, baseUrlPublica,
} = require('../pedidos/pedidoService');
const { ErroPedido, nomeDaVariacao, STATUS, linkPedido } = require('../pedidos/regras');
const rateLimit = require('express-rate-limit');
const { chaveDoIp } = require('../seguranca/ipCliente');
const { ErroFrete } = require('../frete/integracao');
const { envioDoPedido, envioParaTela, comprarEtiqueta, pdfDaEtiqueta, cancelarEtiqueta } = require('../frete/envioService');

const roteador = express.Router();
roteador.use(middlewareAutenticacao);
roteador.use(requerTenant);
roteador.use((req, res, next) => (req.usuario?.clienteId ? next() : res.status(403).json({ erro: 'Acesso negado: usuario sem tenant.' })));
roteador.use(requerModuloLiberado('VENDAS'));
roteador.use(exigirRecurso('catalogoOnline'));

const UUID = /^[0-9a-f-]{36}$/i;
const DIAS_HISTORICO = 7;

function responderErro(res, e, contexto) {
  if (e instanceof ErroPedido) {
    return res.status(e.status).json({ erro: e.message, codigo: e.codigo, campos: e.campos, semEstoque: e.semEstoque });
  }
  if (e?.status && e?.message) {
    // Erro do PSP/configuracao de pagamento (pagamentoService).
    const msg = e.codigo === 'PAGAMENTO_NAO_CONFIGURADO'
      ? 'Conecte uma forma de receber (Conta de recebimento ou Pagamentos) antes de mandar o Pix.'
      : e.codigo === 'PAGADOR_SEM_CPF'
        ? 'Para cobrar pelo Asaas, o cadastro do cliente precisa ter CPF.'
        : e.codigo === 'PSP_ERRO'
          ? 'O provedor de pagamento recusou a cobrança. Confira a conta conectada em Pagamentos.'
          : e.message;
    return res.status(e.status >= 500 ? 502 : e.status).json({ erro: msg, codigo: e.codigo });
  }
  console.error(`[pedidos/${contexto}]`, e);
  return res.status(500).json({ erro: 'Erro ao processar o pedido.' });
}

const CAMPOS_LISTA = {
  id: true, numero: true, nomeCliente: true, telefone: true, itens: true, subtotal: true, frete: true, total: true,
  desconto: true, valorEntrada: true,
  entrega: true, origem: true, status: true, criadoEm: true, pagoEm: true, entregueEm: true, canceladoEm: true,
};

// ---------------------------------------------------------------------
// Quadro
// ---------------------------------------------------------------------
roteador.get('/', requerPermissao('VENDAS', 'visualizar'), async (req, res) => {
  try {
    const desde = new Date(Date.now() - DIAS_HISTORICO * 86400000);
    const pedidos = await prisma.pedido.findMany({
      where: {
        clienteId: req.usuario.clienteId,
        OR: [
          { status: { in: [STATUS.NOVO, STATUS.AGUARDANDO_PAGAMENTO, STATUS.PAGO] } },
          { status: { in: [STATUS.ENTREGUE, STATUS.CANCELADO] }, atualizadoEm: { gte: desde } },
        ],
      },
      select: CAMPOS_LISTA,
      orderBy: { criadoEm: 'desc' },
      take: 300,
    });
    // Envio por transportadora de cada pedido (pro card: quem leva e em que pe esta).
    const envios = pedidos.length
      ? await prisma.envio.findMany({
        where: { clienteId: req.usuario.clienteId, pedidoId: { in: pedidos.map((p) => p.id) } },
        select: { pedidoId: true, status: true, transportadora: true, servicoNome: true },
      })
      : [];
    const porPedido = new Map(envios.map((e) => [e.pedidoId, { status: e.status, transportadora: e.transportadora, servicoNome: e.servicoNome }]));
    res.json({ pedidos: pedidos.map((p) => ({ ...p, envio: porPedido.get(p.id) || null })), diasHistorico: DIAS_HISTORICO });
  } catch (e) {
    responderErro(res, e, 'listar');
  }
});

// ---------------------------------------------------------------------
// Loja online (configuracao)
// ---------------------------------------------------------------------
async function lerLoja(clienteId) {
  const [cliente, config, pagamento] = await Promise.all([
    prisma.cliente.findUnique({ where: { id: clienteId }, select: { slugPublico: true, brandNome: true } }),
    prisma.configuracaoCatalogo.findUnique({ where: { clienteId } }),
    prisma.configuracaoPagamento.findUnique({ where: { clienteId }, select: { provedor: true, ativo: true } }),
  ]);
  const slug = cliente?.slugPublico || null;
  return {
    online: config?.online === true,
    aceitaRetirada: config ? config.aceitaRetirada : true,
    aceitaEntrega: config ? config.aceitaEntrega : false,
    // Como entrega: PROPRIA (motoboy/lojista) ou ENVIO (transportadoras). Um por vez.
    entregaModo: config?.entregaModo === 'ENVIO' ? 'ENVIO' : 'PROPRIA',
    freteEntrega: config?.freteEntrega ?? null,
    freteModo: config?.freteModo === 'DISTANCIA' ? 'DISTANCIA' : 'FIXO',
    freteFaixas: Array.isArray(config?.freteFaixas) ? config.freteFaixas : [],
    origemEntrega: config?.origemEntrega || null,
    freteRegioes: config?.freteRegioes || null,
    freteGratisAcima: config?.freteGratisAcima ?? null,
    pedidoMinimo: config?.pedidoMinimo ?? null,
    ocultarSemEstoque: config ? config.ocultarSemEstoque : true,
    // So vale com recebimento conectado (sem ele o pedido espera o aceite).
    pixAutomatico: config?.pixAutomatico === true && pagamento?.ativo === true,
    // E-mail pro dono quando o Pix de um pedido cai. Padrao: ligado.
    emailVendaPaga: config ? config.emailVendaPaga !== false : true,
    slug,
    // Nome da loja (Dados e marca). Sem ele a loja nao entra no ar.
    nomeLoja: (cliente?.brandNome || '').trim() || null,
    link: slug ? `${baseUrlPublica()}/loja/${slug}` : null,
    pagamentoConectado: pagamento?.ativo === true,
    provedorPagamento: pagamento?.ativo ? pagamento.provedor : null,
  };
}

roteador.get('/loja', requerPermissao('VENDAS', 'visualizar'), async (req, res) => {
  try {
    res.json(await lerLoja(req.usuario.clienteId));
  } catch (e) {
    responderErro(res, e, 'loja');
  }
});

function lerValor(v, campo, campos) {
  if (v === null || v === undefined || v === '') return null;
  const n = paraNumero(v); // "10,50" -> 10.5 (nunca corta a virgula)
  if (!Number.isFinite(n) || n < 0 || n > 100000) { campos.push(campo); return null; }
  return Math.round(n * 100) / 100;
}

roteador.put('/loja', requerPapelPrivilegiado, async (req, res) => {
  try {
    const clienteId = req.usuario.clienteId;
    const b = req.body || {};
    const campos = [];
    const data = {};
    for (const k of ['online', 'aceitaRetirada', 'aceitaEntrega', 'ocultarSemEstoque', 'pixAutomatico', 'emailVendaPaga']) {
      if (b[k] !== undefined) {
        if (typeof b[k] !== 'boolean') campos.push(k);
        else data[k] = b[k];
      }
    }
    if (b.freteEntrega !== undefined) data.freteEntrega = lerValor(b.freteEntrega, 'freteEntrega', campos);
    if (b.pedidoMinimo !== undefined) data.pedidoMinimo = lerValor(b.pedidoMinimo, 'pedidoMinimo', campos);
    if (b.freteGratisAcima !== undefined) data.freteGratisAcima = lerValor(b.freteGratisAcima, 'freteGratisAcima', campos);
    if (b.freteRegioes !== undefined) {
      const rg = normalizarRegioes(b.freteRegioes);
      if (rg.erro) return res.status(422).json({ erro: rg.erro, campos: ['freteRegioes'] });
      data.freteRegioes = rg.regioes === null ? Prisma.DbNull : rg.regioes;
    }
    if (b.entregaModo !== undefined) {
      if (!['PROPRIA', 'ENVIO'].includes(b.entregaModo)) campos.push('entregaModo');
      else data.entregaModo = b.entregaModo;
    }
    if (b.freteModo !== undefined) {
      if (!['FIXO', 'DISTANCIA'].includes(b.freteModo)) campos.push('freteModo');
      else data.freteModo = b.freteModo;
    }
    if (b.freteFaixas !== undefined) {
      const f = normalizarFaixas(b.freteFaixas);
      if (f.erro) return res.status(422).json({ erro: f.erro, campos: ['freteFaixas'] });
      data.freteFaixas = f.faixas;
    }
    if (b.origemEntrega !== undefined) {
      // Endereco de saida das entregas: acha a coordenada uma vez, ao salvar.
      const o = b.origemEntrega || {};
      const cep = String(o.cep || '').replace(/\D/g, '');
      if (cep.length !== 8 || !String(o.rua || '').trim() || !String(o.cidade || '').trim()) {
        return res.status(422).json({ erro: 'Informe CEP, rua, número e cidade de onde saem as entregas.', campos: ['origemEntrega'] });
      }
      const limpo = { cep, rua: String(o.rua).trim().slice(0, 120), numero: String(o.numero || '').trim().slice(0, 20), bairro: String(o.bairro || '').trim().slice(0, 80), cidade: String(o.cidade).trim().slice(0, 80), uf: String(o.uf || '').trim().toUpperCase().slice(0, 2) };
      const ponto = await geocodificar(limpo);
      if (!ponto) return res.status(422).json({ erro: 'Não encontramos esse endereço no mapa. Confira o CEP, a rua e a cidade.', campos: ['origemEntrega'] });
      data.origemEntrega = { ...limpo, ...ponto };
    }
    if (campos.length) return res.status(422).json({ erro: 'Confira os campos destacados.', campos });

    const atual = await prisma.configuracaoCatalogo.findUnique({ where: { clienteId } });
    const final = {
      online: data.online ?? atual?.online ?? false,
      aceitaRetirada: data.aceitaRetirada ?? atual?.aceitaRetirada ?? true,
      aceitaEntrega: data.aceitaEntrega ?? atual?.aceitaEntrega ?? false,
    };
    if (!final.aceitaRetirada && !final.aceitaEntrega) {
      return res.status(422).json({ erro: 'Escolha pelo menos uma forma de entrega: retirada ou entrega.', campos: ['aceitaRetirada', 'aceitaEntrega'] });
    }
    // Um modo de frete por vez: por distancia so vale com faixas e o endereco
    // de saida achado no mapa; sem isso toda entrega falharia na loja.
    const modoFinal = data.freteModo ?? atual?.freteModo ?? 'FIXO';
    if (modoFinal === 'DISTANCIA' && (data.entregaModo ?? atual?.entregaModo ?? 'PROPRIA') !== 'ENVIO') {
      const faixas = data.freteFaixas ?? atual?.freteFaixas;
      const origem = data.origemEntrega ?? atual?.origemEntrega;
      if (!Array.isArray(faixas) || !faixas.length) {
        return res.status(422).json({ erro: 'Cadastre pelo menos uma faixa de km pra cobrar por distância.', campos: ['freteFaixas'] });
      }
      if (!origem?.lat) {
        return res.status(422).json({ erro: 'Informe de onde saem as entregas pra cobrar por distância.', campos: ['origemEntrega'] });
      }
    }
    if (data.pixAutomatico === true) {
      const pag = await prisma.configuracaoPagamento.findUnique({ where: { clienteId }, select: { ativo: true } });
      if (!pag?.ativo) {
        return res.status(422).json({ erro: 'Conecte uma conta de recebimento antes de ligar o Pix automático.', campos: ['pixAutomatico'] });
      }
    }
    if (data.online === true) {
      const marca = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { brandNome: true } });
      if (!(marca?.brandNome || '').trim()) {
        return res.status(422).json({ erro: 'Dê um nome pra sua loja em Configurações › Dados e marca antes de colocar no ar.', codigo: 'SEM_NOME_LOJA', campos: ['online'] });
      }
    }
    if (final.online) {
      const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { slugPublico: true } });
      if (!cliente?.slugPublico) {
        return res.status(422).json({ erro: 'Escolha o endereço da loja antes de colocar no ar.', campos: ['slug'] });
      }
    }
    await prisma.configuracaoCatalogo.upsert({ where: { clienteId }, create: { clienteId, ...data }, update: data });
    res.json(await lerLoja(clienteId));
  } catch (e) {
    responderErro(res, e, 'loja-salvar');
  }
});

// ---------------------------------------------------------------------
// Apoio pra montar pedido na mao
// ---------------------------------------------------------------------
roteador.get('/produtos', requerPermissao('VENDAS', 'criar'), async (req, res) => {
  try {
    const busca = typeof req.query.busca === 'string' ? req.query.busca.trim().slice(0, 60) : '';
    const variacoes = await prisma.variacaoProduto.findMany({
      where: {
        produto: {
          clienteId: req.usuario.clienteId, tipo: 'FISICO', visibilidade: 'ATIVO',
          ...(busca ? { nome: { contains: busca, mode: 'insensitive' } } : {}),
        },
        preco: { gt: 0 },
      },
      select: { id: true, nome: true, preco: true, estoqueAtual: true, produto: { select: { id: true, nome: true, imagemUrl: true } } },
      orderBy: [{ produto: { nome: 'asc' } }, { preco: 'asc' }],
      take: 50,
    });
    // O que da pra vender agora: saldo menos o que pedidos em aberto reservaram.
    const { reservasDoNegocio, disponivel } = require('../pedidos/reservas');
    const reservas = await reservasDoNegocio(prisma, req.usuario.clienteId);
    res.json(variacoes.map((v) => ({
      variacaoId: v.id, nome: nomeDaVariacao(v), preco: v.preco, estoque: disponivel(v.estoqueAtual, reservas.get(v.id)), imagemUrl: v.produto.imagemUrl || null,
    })));
  } catch (e) {
    responderErro(res, e, 'produtos');
  }
});

roteador.get('/clientes', requerPermissao('VENDAS', 'criar'), async (req, res) => {
  try {
    const busca = typeof req.query.busca === 'string' ? req.query.busca.trim().slice(0, 60) : '';
    if (busca.length < 2) return res.json([]);
    const digitos = busca.replace(/\D/g, '');
    const leads = await prisma.lead.findMany({
      where: {
        clienteId: req.usuario.clienteId,
        OR: [
          { nome: { contains: busca, mode: 'insensitive' } },
          ...(digitos.length >= 4 ? [{ telefone: { contains: digitos } }] : []),
        ],
      },
      select: { id: true, nome: true, telefone: true, cpf: true },
      orderBy: { atualizadoEm: 'desc' },
      take: 10,
    });
    res.json(leads.map((l) => ({ id: l.id, nome: l.nome, telefone: l.telefone, temCpf: Boolean(l.cpf) })));
  } catch (e) {
    responderErro(res, e, 'clientes');
  }
});

// POST /pedidos — Vender pelo WhatsApp: monta o pedido e ja manda a cobranca.
roteador.post('/', requerPermissao('VENDAS', 'criar'), async (req, res) => {
  try {
    const clienteId = req.usuario.clienteId;
    const b = req.body || {};
    let { nome, telefone } = b;
    // Cliente escolhido da lista: nome/telefone/CPF vem do cadastro.
    let cpf = b.cpf;
    if (b.leadId) {
      if (typeof b.leadId !== 'string' || !UUID.test(b.leadId)) return res.status(422).json({ erro: 'Cliente inválido.', campos: ['leadId'] });
      const lead = await prisma.lead.findFirst({ where: { id: b.leadId, clienteId }, select: { nome: true, telefone: true, cpf: true } });
      if (!lead) return res.status(422).json({ erro: 'Cliente não encontrado.', campos: ['leadId'] });
      nome = nome || lead.nome;
      telefone = telefone || lead.telefone || '';
      cpf = cpf || lead.cpf || undefined;
    }
    const config = await prisma.configuracaoCatalogo.findUnique({ where: { clienteId } });
    const pagamento = await prisma.configuracaoPagamento.findUnique({ where: { clienteId }, select: { provedor: true, ativo: true } });
    if (!pagamento?.ativo) {
      return res.status(409).json({ erro: 'Conecte uma forma de receber (Conta de recebimento ou Pagamentos) antes de vender pelo WhatsApp.', codigo: 'PAGAMENTO_NAO_CONFIGURADO' });
    }
    let freteManual = null;
    if (b.frete !== undefined && b.frete !== null && b.frete !== '') {
      const f = lerDinheiro(b.frete, { min: 0, max: 100000 });
      if (!f.ok) return res.status(422).json({ erro: `Frete inválido: ${f.erro}`, campos: ['frete'] });
      freteManual = f.valor;
    }
    // Nova tentativa depois de a cobranca falhar: reaproveita o pedido NOVO que
    // ja foi criado, em vez de abrir outro igual.
    let repetir = null;
    if (typeof b.pedidoId === 'string' && UUID.test(b.pedidoId)) {
      const anterior = await pedidoDoTenant(clienteId, b.pedidoId).catch(() => null);
      if (anterior && anterior.status === 'NOVO' && anterior.origem === 'WHATSAPP') repetir = anterior;
    }
    const pedido = repetir || await criarPedido({
      clienteId,
      origem: 'WHATSAPP',
      entrada: { itens: b.itens, entrega: b.entrega, endereco: b.endereco, nome, telefone, cpf, observacao: b.observacao },
      config: config || {},
      exigeCpf: pagamento.provedor === 'ASAAS',
      freteManual,
    });
    try {
      const r = await aceitarECobrar(pedido, { metodo: b.metodo === 'LINK' ? 'LINK' : 'PIX' });
      res.status(201).json({ pedido: r.pedido, mensagem: r.mensagem, whatsapp: r.whatsapp, link: linkPedido(baseUrlPublica(), r.pedido.tokenPublico) });
    } catch (errCobranca) {
      // O pedido ficou criado como NOVO: aparece no quadro pra tentar de novo.
      if (errCobranca instanceof ErroPedido || errCobranca?.status) {
        const status = errCobranca.status >= 500 ? 502 : errCobranca.status;
        return res.status(status).json({
          erro: `Pedido #${pedido.numero} criado, mas a cobrança não saiu: ${errCobranca.message}`,
          codigo: errCobranca.codigo || 'COBRANCA_FALHOU',
          pedidoId: pedido.id,
        });
      }
      throw errCobranca;
    }
  } catch (e) {
    responderErro(res, e, 'criar');
  }
});

// ---------------------------------------------------------------------
// Pedido
// ---------------------------------------------------------------------
async function carregar(req, res) {
  const pedido = await pedidoDoTenant(req.usuario.clienteId, req.params.id);
  if (!pedido) {
    res.status(404).json({ erro: 'Pedido não encontrado.' });
    return null;
  }
  return pedido;
}

roteador.get('/:id', requerPermissao('VENDAS', 'visualizar'), async (req, res) => {
  try {
    const pedido = await carregar(req, res);
    if (!pedido) return;
    const [envio, cobranca, venda] = await Promise.all([
      envioDoPedido(pedido),
      pedido.cobrancaId
        ? prisma.cobranca.findFirst({
          where: { id: pedido.cobrancaId, clienteId: pedido.clienteId },
          select: { id: true, status: true, metodo: true, valor: true, qrCode: true, linkUrl: true, criadoEm: true, pagoEm: true, provedor: true },
        })
        : null,
      pedido.vendaId
        ? prisma.venda.findFirst({ where: { id: pedido.vendaId, clienteId: pedido.clienteId }, select: { id: true, numero: true, metodoPagamento: true } })
        : null,
    ]);
    // eslint-disable-next-line no-unused-vars
    const { tokenPublico, ...resto } = pedido;
    res.json({ ...resto, linkPublico: linkPedido(baseUrlPublica(), tokenPublico), cobranca, venda, envio: envioParaTela(envio) });
  } catch (e) {
    responderErro(res, e, 'detalhe');
  }
});

roteador.post('/:id/aceitar', requerPermissao('VENDAS', 'editar'), async (req, res) => {
  try {
    const pedido = await carregar(req, res);
    if (!pedido) return;
    if (pedido.status !== STATUS.NOVO) return res.status(409).json({ erro: 'Esse pedido já foi aceito.', codigo: 'TRANSICAO_INVALIDA' });
    const r = await aceitarECobrar(pedido, { metodo: req.body?.metodo === 'LINK' ? 'LINK' : 'PIX' });
    res.json({ pedido: r.pedido, mensagem: r.mensagem, whatsapp: r.whatsapp });
  } catch (e) {
    responderErro(res, e, 'aceitar');
  }
});

roteador.post('/:id/reenviar', requerPermissao('VENDAS', 'editar'), async (req, res) => {
  try {
    const pedido = await carregar(req, res);
    if (!pedido) return;
    if (pedido.status !== STATUS.AGUARDANDO_PAGAMENTO) return res.status(409).json({ erro: 'Esse pedido não está esperando pagamento.', codigo: 'TRANSICAO_INVALIDA' });
    const r = await aceitarECobrar(pedido, { metodo: req.body?.metodo === 'LINK' ? 'LINK' : 'PIX' });
    res.json({ pedido: r.pedido, mensagem: r.mensagem, whatsapp: r.whatsapp });
  } catch (e) {
    responderErro(res, e, 'reenviar');
  }
});

roteador.post('/:id/pago', requerPermissao('VENDAS', 'editar'), async (req, res) => {
  try {
    const pedido = await carregar(req, res);
    if (!pedido) return;
    const r = await marcarComoPago(pedido, { metodoPagamento: String(req.body?.metodoPagamento || 'DINHEIRO').toUpperCase() });
    res.json({ pedido: r.pedido, venda: { id: r.venda.id, numero: r.venda.numero }, estoqueInsuficiente: r.estoqueInsuficiente });
  } catch (e) {
    responderErro(res, e, 'pago');
  }
});

roteador.post('/:id/entregar', requerPermissao('VENDAS', 'editar'), async (req, res) => {
  try {
    const pedido = await carregar(req, res);
    if (!pedido) return;
    // Com transportadora, "entregue" e a confirmacao manual do lojista (o normal e o aviso da transportadora).
    const envio = await envioDoPedido(pedido);
    res.json({ pedido: await entregar(pedido, envio ? { texto: `Seu pedido #${pedido.numero} foi entregue. Obrigado pela compra!` } : {}) });
  } catch (e) {
    responderErro(res, e, 'entregar');
  }
});

roteador.post('/:id/cancelar', requerPermissao('VENDAS', 'editar'), async (req, res) => {
  try {
    const pedido = await carregar(req, res);
    if (!pedido) return;
    const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim().slice(0, 200) : '';
    res.json({ pedido: await cancelar(pedido, { motivo: motivo || null }) });
  } catch (e) {
    responderErro(res, e, 'cancelar');
  }
});

// ---------------------------------------------------------------------
// Envio por transportadora (etiqueta)
// ---------------------------------------------------------------------
function responderErroFrete(res, e, contexto) {
  if (e instanceof ErroFrete) return res.status(e.status).json({ erro: e.message, codigo: e.codigo, ...(e.extra || {}) });
  return responderErro(res, e, contexto);
}

// Compra e gera a etiqueta com o saldo do lojista no Melhor Envio. Gasta
// dinheiro: so quem edita pedidos, e com freio contra clique repetido.
const limitadorEtiqueta = rateLimit({ keyGenerator: chaveDoIp, windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas tentativas seguidas. Aguarde um minuto.' } });

roteador.post('/:id/envio/comprar', requerPermissao('VENDAS', 'editar'), limitadorEtiqueta, async (req, res) => {
  try {
    const pedido = await carregar(req, res);
    if (!pedido) return;
    const visto = Number(req.body?.custoConfirmado);
    const envio = await comprarEtiqueta(pedido, { custoConfirmado: Number.isFinite(visto) && visto > 0 && visto < 100000 ? visto : null });
    res.json({ envio: envioParaTela(envio) });
  } catch (e) {
    responderErroFrete(res, e, 'envio-comprar');
  }
});

// PDF da etiqueta (ou ?doc=dace: a declaracao de conteudo). Passa pelo
// servidor: o arquivo tem nome e endereco do cliente final, entao so sai pra
// usuario logado do proprio negocio, sem cache e sem link publico.
roteador.get('/:id/envio/etiqueta', requerPermissao('VENDAS', 'visualizar'), limitadorEtiqueta, async (req, res) => {
  try {
    const pedido = await carregar(req, res);
    if (!pedido) return;
    const dace = req.query.doc === 'dace';
    const r = await pdfDaEtiqueta(pedido, { dace });
    if (r.link) return res.json({ link: r.link });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${dace ? 'declaracao' : 'etiqueta'}-pedido-${pedido.numero}.pdf"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.send(r.pdf);
  } catch (e) {
    responderErroFrete(res, e, 'envio-etiqueta');
  }
});

roteador.post('/:id/envio/cancelar', requerPermissao('VENDAS', 'editar'), limitadorEtiqueta, async (req, res) => {
  try {
    const pedido = await carregar(req, res);
    if (!pedido) return;
    const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim().slice(0, 200) : '';
    res.json({ envio: envioParaTela(await cancelarEtiqueta(pedido, { motivo: motivo || null })) });
  } catch (e) {
    responderErroFrete(res, e, 'envio-cancelar');
  }
});

module.exports = roteador;
