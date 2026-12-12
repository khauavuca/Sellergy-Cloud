// Catalogo online publico (/loja/:slug) e acompanhamento do pedido.
// Montado em /publico/loja (src/index.js). Frente B da fase 2.
//
//   GET  /publico/loja/:slug            -> vitrine (negocio, entrega, categorias, produtos)
//   POST /publico/loja/:slug/pedidos    -> cria o pedido { itens:[{variacaoId, quantidade}], entrega, endereco?, nome, telefone, cpf?, observacao? }
//   GET  /publico/loja/pedido/:token    -> acompanhamento do pedido (link que vai no WhatsApp)
//
// Seguranca:
//   - sem sessao (isento de CSRF como o resto de /publico);
//   - a loja some (404) se o catalogo online estiver desligado, se o plano nao
//     tiver `catalogoOnline` ou se a conta estiver suspensa/sem operar;
//   - preco, frete e total SEMPRE recalculados no servidor (pedidos/regras.js);
//   - estoque conferido no pedido (dentro da transacao com lock);
//   - token do pedido aleatorio (18 bytes), sem enumerar;
//   - limite de requisicoes proprio, mais apertado na escrita.

const express = require('express');
const rateLimit = require('express-rate-limit');
const { chaveDoIp } = require('../seguranca/ipCliente');
const QRCode = require('qrcode');
const prisma = require('../prisma');
const { temRecurso } = require('../planos/recursos');
const { situacaoAssinatura } = require('../assinatura/situacao');
const { criarPedido, aposPedidoDaLoja, gerarPixDoPedido } = require('../pedidos/pedidoService');
const { reservasDoNegocio, disponivel } = require('../pedidos/reservas');
const { ErroPedido, nomeDaVariacao } = require('../pedidos/regras');
const { aparenciaPublica } = require('../conta/aparencia');
const { consultarPresente } = require('../services/campanhaPresente');
const { cotarEntrega, cotaPeloEndereco } = require('../pedidos/frete');
const { cotarTransportadoras, transportadoraDisponivel, opcaoPublica } = require('../frete/cotacao');
const { logoDaTransportadora } = require('../frete/servicos');
const { normalizarItens } = require('../pedidos/regras');

const roteador = express.Router();

const limitadorLeitura = rateLimit({ keyGenerator: chaveDoIp, windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });
const limitadorEscrita = rateLimit({
  keyGenerator: chaveDoIp,
  windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  message: { erro: 'Muitos pedidos seguidos. Tente de novo mais tarde.' },
});

// Cotacao de frete: o cliente troca de endereco e de sacola algumas vezes antes
// de fechar. Limite proprio (a escrita de pedidos e bem mais apertada).
const limitadorCotacao = rateLimit({
  keyGenerator: chaveDoIp,
  windowMs: 10 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false,
  message: { erro: 'Muitas cotações seguidas. Tente de novo em alguns minutos.' },
});

const LIMITE_QTD_VITRINE = 20;

/** Negocio com a loja online no ar (ou null). */
async function lojaOnline(slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const cliente = await prisma.cliente.findUnique({
    where: { slugPublico: slug },
    select: {
      id: true, nome: true, brandNome: true, brandLogo: true, status: true,
      plano: true, statusAssinatura: true, trialAte: true, modulosLiberados: true,
      configuracaoCatalogo: true, aparenciaLoja: true,
      configuracaoPagamento: { select: { provedor: true, ativo: true } },
    },
  });
  if (!cliente || cliente.status !== 'ACTIVE') return null;
  if (!situacaoAssinatura(cliente).podeOperar) return null;
  if (!temRecurso(cliente, 'catalogoOnline')) return null;
  if (cliente.modulosLiberados?.VENDAS !== true) return null;
  const config = cliente.configuracaoCatalogo;
  if (!config?.online) return null;
  if (!config.aceitaRetirada && !config.aceitaEntrega) return null;
  return { cliente, config };
}

const indisponivel = (res) => res.status(404).json({ erro: 'Loja online indisponível neste endereço.', codigo: 'LOJA_INDISPONIVEL' });

/** So digitos, com DDI 55 quando vier so DDD + numero. null se nao parece telefone. */
function paraWaMe(texto) {
  let d = String(texto || '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d.length >= 12 && d.length <= 13 ? d : null;
}

/**
 * Numero de WhatsApp que recebe o pedido: o conectado na tela Bots (QR Code
 * ou oficial confirmado); sem bot conectado, o telefone do cadastro.
 */
async function whatsappDoNegocio(clienteId) {
  const bots = await prisma.bot.findMany({
    where: { clienteId },
    select: { provedorCanal: true, statusConexaoBaileys: true, baileysNumeroConectado: true, oficialNumeroExibicao: true, webhookConfirmadoEm: true },
    orderBy: { criadoEm: 'asc' },
  });
  for (const b of bots) {
    if (b.provedorCanal === 'BAILEYS' && b.statusConexaoBaileys === 'CONECTADO' && paraWaMe(b.baileysNumeroConectado)) return paraWaMe(b.baileysNumeroConectado);
    if (b.provedorCanal === 'META_CLOUD' && b.webhookConfirmadoEm && paraWaMe(String(b.oficialNumeroExibicao || '').split('·')[0])) {
      return paraWaMe(String(b.oficialNumeroExibicao).split('·')[0]);
    }
  }
  const c = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { telefone: true } });
  return paraWaMe(c?.telefone);
}

const brl = (v) => `R$ ${Number(v || 0).toFixed(2).replace('.', ',')}`;

/** Mensagem que o cliente manda pro negocio depois de fechar o pedido. */
function mensagemDoPedido(pedido) {
  const itens = (Array.isArray(pedido.itens) ? pedido.itens : [])
    .map((i) => `• ${i.quantidade}x ${i.nome} — ${brl(i.subtotal ?? (i.precoUnitario * i.quantidade))}`);
  const receber = pedido.entrega === 'ENTREGA' ? 'entrega' : 'retirada na loja';
  return [`Olá! Acabei de fazer o pedido #${pedido.numero} pelo catálogo:`, ...itens, `Total: ${brl(pedido.total)} (${receber})`].join('\n');
}

/** O Asaas cobra com CPF de quem paga: a loja pede o CPF so nesse caso. */
function exigeCpf(cliente) {
  return cliente.configuracaoPagamento?.ativo === true && cliente.configuracaoPagamento.provedor === 'ASAAS';
}

// Cartao do pedido: o corpo traz so o token do banco (nunca o cartao) e o
// valor sai do pedido. Limite curto: tentativa de cartao e alvo de teste de
// cartao roubado.
const limitadorCartao = rateLimit({ keyGenerator: chaveDoIp, windowMs: 15 * 60 * 1000, max: 6, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas tentativas. Espere alguns minutos ou pague com Pix.' } });

async function pedidoParaPagar(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const pedido = await prisma.pedido.findUnique({
    where: { tokenPublico: token },
    select: { id: true, clienteId: true, numero: true, total: true, valorEntrada: true, status: true, nomeCliente: true, telefone: true },
  });
  return pedido && pedido.status === 'AGUARDANDO_PAGAMENTO' ? pedido : null;
}

function responderCartao(res, e, onde) {
  if (e?.status && e.status < 500) return res.status(e.status).json({ erro: e.message, codigo: e.codigo });
  if (e?.status === 502) return res.status(502).json({ erro: e.message });
  console.error(`[publico/${onde}]`, e?.message);
  return res.status(500).json({ erro: 'Não deu pra processar o pagamento. Tente de novo.' });
}

roteador.post('/pedido/:token/cartao', limitadorCartao, async (req, res) => {
  try {
    const pedido = await pedidoParaPagar(req.params.token);
    if (!pedido) return res.status(409).json({ erro: 'Esse pedido não está esperando pagamento.' });
    const r = await require('../services/pagamentoCartao').cobrarCartao({
      clienteId: pedido.clienteId, origem: 'PEDIDO', refId: pedido.id, valor: require('../pedidos/pedidoService').valorACobrar(pedido),
      descricao: `Pedido #${pedido.numero}`, corpo: req.body || {}, pagadorBase: { nome: pedido.nomeCliente },
    });
    return res.json(r);
  } catch (e) {
    return responderCartao(res, e, 'pedido-cartao');
  }
});

roteador.post('/pedido/:token/cartao-link', limitadorCartao, async (req, res) => {
  try {
    const pedido = await pedidoParaPagar(req.params.token);
    if (!pedido) return res.status(409).json({ erro: 'Esse pedido não está esperando pagamento.' });
    const r = await require('../services/pagamentoCartao').linkCartao({
      clienteId: pedido.clienteId, origem: 'PEDIDO', refId: pedido.id, valor: require('../pedidos/pedidoService').valorACobrar(pedido),
      descricao: `Pedido #${pedido.numero}`, pagador: { nome: pedido.nomeCliente, telefone: pedido.telefone },
    });
    return res.json(r);
  } catch (e) {
    return responderCartao(res, e, 'pedido-cartao-link');
  }
});

// "Tentar o Pix de novo" / "Gerar o Pix" na pagina do pedido (loja com
// pagamento pela loja). Reaproveita o Pix pendente; nao manda mensagem.
roteador.post('/pedido/:token/pix', limitadorCartao, async (req, res) => {
  try {
    const token = req.params.token;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    const pedido = await prisma.pedido.findUnique({ where: { tokenPublico: token } });
    if (!pedido || pedido.status !== 'AGUARDANDO_PAGAMENTO') return res.status(409).json({ erro: 'Esse pedido não está esperando pagamento.' });
    await gerarPixDoPedido(pedido);
    return res.json({ ok: true });
  } catch (e) {
    // 409 (e nao 502): a Cloudflare troca o corpo de um 502 da origem.
    return res.status(409).json({ erro: 'O Pix não está disponível agora. Pague com cartão ou tente de novo em alguns minutos.', codigo: 'PIX_INDISPONIVEL' });
  }
});

roteador.get('/pedido/:token', limitadorLeitura, async (req, res) => {
  try {
    const token = req.params.token;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    const pedido = await prisma.pedido.findUnique({
      where: { tokenPublico: token },
      select: {
        id: true, clienteId: true, numero: true, nomeCliente: true, itens: true, subtotal: true, frete: true, total: true, valorEntrada: true,
        entrega: true, endereco: true, status: true, cobrancaId: true, linkPagamento: true, formaEscolhida: true, erroCobranca: true,
        criadoEm: true, pagoEm: true, entregueEm: true, canceladoEm: true,
      },
    });
    if (!pedido) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    const negocio = await prisma.cliente.findUnique({
      where: { id: pedido.clienteId },
      select: { nome: true, brandNome: true, brandLogo: true, slugPublico: true, aparenciaLoja: true },
    });

    let pagamento = null;
    if (pedido.status === 'AGUARDANDO_PAGAMENTO' && pedido.cobrancaId) {
      const cob = await prisma.cobranca.findFirst({
        where: { id: pedido.cobrancaId, clienteId: pedido.clienteId },
        select: { status: true, metodo: true, qrCode: true, linkUrl: true, vencimento: true },
      });
      if (cob && cob.status === 'PENDENTE') {
        pagamento = {
          metodo: cob.metodo,
          pixCopiaECola: cob.qrCode || null,
          qrCodeImagem: cob.qrCode ? await QRCode.toDataURL(cob.qrCode, { margin: 1, width: 280 }).catch(() => null) : null,
          link: cob.linkUrl || pedido.linkPagamento || null,
          vencimento: cob.vencimento,
          cartao: await require('../services/pagamentoCartao').opcoesCartao(pedido.clienteId).catch(() => null),
        };
      }
    }
    // Pagamento pela loja: o cliente escolheu a forma ao fechar o pedido e paga
    // aqui mesmo. Sem Pix pendente (escolheu cartao, ou o banco recusou o Pix),
    // a tela oferece o cartao e o botao de gerar o Pix.
    const pagaNaLoja = pedido.status === 'AGUARDANDO_PAGAMENTO' && !!pedido.formaEscolhida;
    if (pagaNaLoja) {
      if (!pagamento) {
        pagamento = {
          metodo: 'PIX', pixCopiaECola: null, qrCodeImagem: null, link: null, vencimento: null,
          cartao: await require('../services/pagamentoCartao').opcoesCartao(pedido.clienteId).catch(() => null),
        };
      }
      pagamento.forma = pedido.formaEscolhida;
      pagamento.pixFalhou = !pagamento.pixCopiaECola && !!pedido.erroCobranca;
      pagamento.podeGerarPix = true;
    }

    // Envio por transportadora: o cliente ve quem leva, o prazo e o rastreio.
    const envio = pedido.entrega === 'ENTREGA'
      ? await prisma.envio.findFirst({
        where: { pedidoId: pedido.id, clienteId: pedido.clienteId },
        select: { status: true, servicoNome: true, transportadora: true, transportadoraId: true, prazoDias: true, rastreio: true, postadoEm: true },
      })
      : null;

    // Botao "mandar no WhatsApp da loja" (mensagem pronta com o pedido).
    const numeroZap = pedido.status === 'CANCELADO' ? null : await whatsappDoNegocio(pedido.clienteId).catch(() => null);
    res.json({
      negocio: {
        nome: negocio?.brandNome || negocio?.nome || '', logo: negocio?.brandLogo || null, slug: negocio?.slugPublico || null,
        whatsappUrl: numeroZap ? `https://wa.me/${numeroZap}?text=${encodeURIComponent(mensagemDoPedido(pedido))}` : null,
      },
      // Visual da loja sem capa/aviso (pagina do pedido e mais enxuta).
      aparencia: { ...aparenciaPublica('loja', negocio?.aparenciaLoja), capa: null, aviso: '' },
      pedido: {
        numero: pedido.numero,
        primeiroNome: String(pedido.nomeCliente || '').trim().split(/\s+/)[0],
        itens: (Array.isArray(pedido.itens) ? pedido.itens : []).map((i) => ({
          nome: i.nome, quantidade: i.quantidade, precoUnitario: i.precoUnitario, subtotal: i.subtotal,
        })),
        subtotal: pedido.subtotal,
        frete: pedido.frete,
        total: pedido.total,
        // Aluguel com entrada: paga agora so a entrada; o restante e na retirada.
        valorAgora: require('../pedidos/pedidoService').valorACobrar(pedido),
        restante: Math.max(0, Math.round((pedido.total - require('../pedidos/pedidoService').valorACobrar(pedido)) * 100) / 100),
        entrega: pedido.entrega,
        endereco: pedido.endereco,
        status: pedido.status,
        criadoEm: pedido.criadoEm,
        pagoEm: pedido.pagoEm,
        entregueEm: pedido.entregueEm,
        canceladoEm: pedido.canceladoEm,
        envio: envio ? {
          transportadora: envio.transportadora, servico: envio.servicoNome, prazoDias: envio.prazoDias,
          logo: envio.transportadoraId ? `/publico/loja/logo-transportadora/${envio.transportadoraId}` : null,
          postado: Boolean(envio.postadoEm), entregue: envio.status === 'ENTREGUE',
          rastreio: envio.rastreio, linkRastreio: require('../frete/envioService').linkRastreio(envio.rastreio),
        } : null,
      },
      pagamento,
      pagaNaLoja,
    });
  } catch (e) {
    console.error('[publico/loja/pedido]', e);
    res.status(500).json({ erro: 'Erro ao carregar o pedido.' });
  }
});

roteador.get('/:slug', limitadorLeitura, async (req, res) => {
  try {
    const loja = await lojaOnline(req.params.slug);
    if (!loja) return indisponivel(res);
    const { cliente, config } = loja;

    const produtos = await prisma.produto.findMany({
      where: { clienteId: cliente.id, tipo: 'FISICO', visibilidade: 'ATIVO' },
      select: {
        id: true, nome: true, descricao: true, imagemUrl: true, fotosExtras: true, criadoEm: true,
        temDevolucao: true, diasParaDevolucaoPadrao: true, entradaPercentual: true,
        categoria: { select: { nome: true } },
        variacoes: { select: { id: true, nome: true, preco: true, estoqueAtual: true, imagemUrl: true }, orderBy: { preco: 'asc' } },
      },
      orderBy: { nome: 'asc' },
    });

    // Peca presa em pedido que ainda espera pagamento nao esta a venda: a
    // vitrine mostra o saldo menos a reserva (pedidos/reservas.js).
    const reservas = await reservasDoNegocio(prisma, cliente.id);
    const vitrine = [];
    for (const p of produtos) {
      const variacoes = p.variacoes
        .map((v) => ({ ...v, estoqueAtual: disponivel(v.estoqueAtual, reservas.get(v.id)) }))
        .filter((v) => typeof v.preco === 'number' && v.preco > 0)
        .filter((v) => !config.ocultarSemEstoque || v.estoqueAtual > 0)
        .map((v) => ({
          id: v.id,
          nome: nomeDaVariacao({ ...v, produto: p }),
          rotulo: v.nome,
          preco: v.preco,
          disponivel: v.estoqueAtual > 0,
          // So o teto da quantidade (nao o estoque exato acima disso).
          maximo: Math.max(0, Math.min(v.estoqueAtual, LIMITE_QTD_VITRINE)),
          imagemUrl: v.imagemUrl || null,
        }));
      if (!variacoes.length) continue;
      vitrine.push({
        id: p.id,
        nome: p.nome,
        descricao: config.mostrarDescricao ? p.descricao || null : null,
        categoria: p.categoria?.nome || 'Outros',
        criadoEm: p.criadoEm,
        // Aluguel: prazo de devolucao e a entrada (%) paga no pedido, se houver.
        aluguel: p.temDevolucao
          ? { dias: p.diasParaDevolucaoPadrao || null, entradaPct: require('../financeiro/entradaAluguel').percentualEntrada(p) }
          : null,
        imagemUrl: config.mostrarFoto ? p.imagemUrl || variacoes.find((v) => v.imagemUrl)?.imagemUrl || null : null,
        // Galeria: principal, extras do produto e depois as fotos das variacoes.
        fotos: config.mostrarFoto ? [...new Set([p.imagemUrl, ...(p.fotosExtras || []), ...variacoes.map((v) => v.imagemUrl)].filter(Boolean))].slice(0, 12) : [],
        variacoes: config.mostrarFoto ? variacoes : variacoes.map((v) => ({ ...v, imagemUrl: null })),
      });
    }
    const categorias = [...new Set(vitrine.map((p) => p.categoria))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

    // Entrega por envio: so vale com transportadora pronta (conta conectada e
    // servicos escolhidos). Sem isso a loja nao oferece entrega.
    const porEnvio = config.entregaModo === 'ENVIO';
    const temTransportadora = await transportadoraDisponivel(cliente.id, config);
    const fazEntrega = Boolean(config.aceitaEntrega && (!porEnvio || temTransportadora));
    const propriaLigada = fazEntrega && !porEnvio;

    // Pacotes de sessoes na vitrine da loja (com a foto do servico): a compra
    // e o agendamento acontecem no link da agenda, se ele estiver no ar.
    const negocioAgenda = await require('../agenda/agendamentoPublico').negocioPorSlug(req.params.slug).catch(() => null);
    const pacotesDaLoja = negocioAgenda ? await require('../agenda/pacotesPublico').vitrine(negocioAgenda).catch(() => []) : [];

    res.json({
      pacotes: pacotesDaLoja,
      pacotePagamento: require('../agenda/pacotesPublico').modoPagamento(negocioAgenda),
      negocio: {
        nome: cliente.brandNome || cliente.nome, logo: cliente.brandLogo || null, corDestaque: config.corDestaque || null,
        temWhatsapp: Boolean(await whatsappDoNegocio(cliente.id)),
      },
      aparencia: aparenciaPublica('loja', cliente.aparenciaLoja),
      entrega: {
        aceitaRetirada: config.aceitaRetirada,
        aceitaEntrega: fazEntrega,
        freteEntrega: propriaLigada ? Number(config.freteEntrega) || 0 : null,
        freteModo: propriaLigada && config.freteModo === 'DISTANCIA' ? 'DISTANCIA' : 'FIXO',
        // So o necessario pra mostrar "a partir de" e o limite.
        freteFaixas: propriaLigada && config.freteModo === 'DISTANCIA' && Array.isArray(config.freteFaixas) ? config.freteFaixas : [],
        pedidoMinimo: Number(config.pedidoMinimo) > 0 ? Number(config.pedidoMinimo) : null,
        // Frete sai pelo endereco (km ou estado): a loja cota antes de fechar.
        cotaPeloEndereco: Boolean(propriaLigada && cotaPeloEndereco(config)),
        cidadeLoja: propriaLigada && config.freteRegioes?.ativo ? { cidade: config.freteRegioes.cidade, uf: config.freteRegioes.uf } : null,
        freteGratisAcima: fazEntrega && Number(config.freteGratisAcima) > 0 ? Number(config.freteGratisAcima) : null,
        // Transportadoras ligadas: o checkout cota pelo CEP e mostra as opcoes (com logo, preco e prazo).
        transportadoras: temTransportadora,
      },
      pedeCpf: exigeCpf(cliente),
      // Pix gerado na hora (com link de cartao, quando o banco tem): o checkout avisa que paga na proxima tela.
      pagamentoNaHora: config.pixAutomatico === true,
      categorias,
      produtos: vitrine,
    });
  } catch (e) {
    console.error('[publico/loja]', e);
    res.status(500).json({ erro: 'Erro ao carregar a loja.' });
  }
});

// Logo da transportadora (PNG/JPEG do Melhor Envio), servida por aqui: o app
// so aceita imagem do proprio dominio e o cliente final nao fala com terceiros.
roteador.get('/logo-transportadora/:id', limitadorLeitura, async (req, res) => {
  try {
    const logo = await logoDaTransportadora(req.params.id);
    if (!logo) return res.status(404).end();
    res.set({ 'Content-Type': logo.tipo, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    return res.send(logo.buf);
  } catch (e) {
    return res.status(404).end();
  }
});

// Formas de entrega pro endereco do cliente, com preco e prazo: a entrega da
// loja (fixo, km ou regiao) e as transportadoras ligadas. A mesma conta vale
// no pedido (o servidor recota ao fechar). `valor`/`km`/`zona` continuam na
// raiz por compatibilidade: sao os da entrega da loja.
roteador.post('/:slug/frete', limitadorCotacao, async (req, res) => {
  try {
    const loja = await lojaOnline(req.params.slug);
    if (!loja) return indisponivel(res);
    const { config, cliente } = loja;
    const endereco = req.body?.enderecoDados || {};
    const opcoes = [];

    // A loja escolhe UM jeito de entregar: propria (motoboy) ou por envio (transportadoras).
    const porEnvio = config.entregaModo === 'ENVIO';

    // 1) Entrega da propria loja.
    const propria = porEnvio
      ? { erro: 'Não achamos uma forma de envio pra esse endereço. Fale com a loja.', codigo: 'FORA_DA_AREA' }
      : cotaPeloEndereco(config)
        ? await cotarEntrega(config, endereco)
        : { valor: Number(config.freteEntrega) || 0, km: null, zona: 'CIDADE' };

    // 2) Transportadoras (so com a sacola: peso e medidas saem do banco).
    let transportadoras = { opcoes: [] };
    if (Array.isArray(req.body?.itens) && req.body.itens.length && await transportadoraDisponivel(cliente.id, config)) {
      let itens = null;
      try { itens = normalizarItens(req.body.itens); } catch { itens = null; }
      if (itens) transportadoras = await cotarTransportadoras({ clienteId: cliente.id, config, cepDestino: endereco.cep, itens });
    }
    // Com transportadora ligada, a tabela manual "fora da cidade" vira reserva:
    // so aparece se nenhuma transportadora atender.
    const propriaVale = !propria.erro && !(transportadoras.opcoes.length && propria.zona && propria.zona !== 'CIDADE');
    if (propriaVale) {
      opcoes.push({
        id: 'PROPRIA', tipo: 'PROPRIA', nome: propria.zona === 'CIDADE' ? 'Entrega da loja' : 'Envio pela loja', transportadora: null, logo: null,
        valor: propria.valor, km: propria.km, prazoDe: propria.prazoDe ?? null, prazoAte: propria.prazoAte ?? null,
      });
    }
    opcoes.push(...transportadoras.opcoes.map(opcaoPublica));

    if (!opcoes.length) {
      if (propria.erro) return res.status(422).json(propria);
      return res.status(422).json({ erro: 'Não achamos uma forma de entrega pra esse endereço. Fale com a loja.', codigo: 'FORA_DA_AREA' });
    }
    return res.json({ ...(propriaVale ? propria : { valor: null, km: null, zona: null }), opcoes, estimado: transportadoras.estimado === true });
  } catch (e) {
    console.error('[publico/loja/frete]', e?.message);
    return res.status(500).json({ erro: 'Não deu pra calcular o frete agora. Tente de novo.' });
  }
});

// CEP -> endereco (ViaCEP), pela API pra nao depender do navegador do cliente.
roteador.get('/cep/:cep', limitadorLeitura, async (req, res) => {
  const cep = String(req.params.cep || '').replace(/\D/g, '');
  if (cep.length !== 8) return res.status(422).json({ erro: 'CEP precisa ter 8 números.' });
  try {
    const { fetchComRetentativa } = require('../utils/httpSeguro');
    const r = await fetchComRetentativa(`https://viacep.com.br/ws/${cep}/json/`, { method: 'GET' }, { timeoutMs: 6000, tentativas: 2 });
    const j = r.ok ? await r.json() : null;
    if (!j || j.erro) return res.json({ encontrado: false });
    return res.json({ encontrado: true, rua: j.logradouro || '', bairro: j.bairro || '', cidade: j.localidade || '', uf: j.uf || '' });
  } catch (e) {
    console.error('[publico/cep]', e?.message);
    return res.json({ encontrado: false, indisponivel: true });
  }
});

// Presente de campanha pelo codigo do link (?p=CODIGO): o que vale e quanto resta.
roteador.get('/:slug/presente/:codigo', limitadorLeitura, async (req, res) => {
  try {
    const loja = await lojaOnline(req.params.slug);
    if (!loja) return indisponivel(res);
    return res.json(await consultarPresente(loja.cliente.id, req.params.codigo));
  } catch (e) {
    console.error('[publico/loja/presente]', e?.message);
    return res.status(500).json({ erro: 'Não deu pra ver o presente agora.' });
  }
});

// Presentes do cliente logado nesta loja (sem o link): aparecem sozinhos na sacola.
roteador.get('/:slug/meus-presentes', limitadorLeitura, async (req, res) => {
  try {
    const sessao = await require('../clientesFinais/conta').lerSessaoConferida(req);
    if (!sessao) return res.json({ presentes: [] });
    const loja = await lojaOnline(req.params.slug);
    if (!loja) return indisponivel(res);
    return res.json({ presentes: await require('../services/campanhaPresente').presentesDoTelefone(loja.cliente.id, sessao.telefone) });
  } catch (e) {
    console.error('[publico/loja/meus-presentes]', e?.message);
    return res.json({ presentes: [] });
  }
});

roteador.post('/:slug/pedidos', limitadorEscrita, async (req, res) => {
  try {
    const loja = await lojaOnline(req.params.slug);
    if (!loja) return indisponivel(res);
    const corpo = req.body || {};
    // Pedir pela loja exige a conta (codigo pelo WhatsApp): o negocio capta
    // o cliente com numero confirmado, aniversario e e-mail. O telefone do
    // pedido e sempre o verificado, nunca o digitado.
    const contaCliente = require('../clientesFinais/conta');
    const sessao = await contaCliente.lerSessaoConferida(req);
    if (!sessao) return res.status(401).json({ erro: 'Entre com seu WhatsApp pra fazer o pedido.', codigo: 'SEM_SESSAO' });
    const pedido = await criarPedido({
      clienteId: loja.cliente.id,
      origem: 'CATALOGO',
      entrada: {
        itens: corpo.itens, entrega: corpo.entrega, endereco: corpo.endereco, enderecoDados: corpo.enderecoDados,
        envio: typeof corpo.envio === 'string' ? corpo.envio.slice(0, 20) : undefined,
        nome: corpo.nome, telefone: sessao.telefone, cpf: corpo.cpf, observacao: corpo.observacao,
        presente: corpo.presente,
        telefoneVerificado: sessao.telefone,
      },
      config: loja.config,
      exigeCpf: exigeCpf(loja.cliente),
    });
    contaCliente.completarCadastrosDaSessao(sessao).catch(() => {});
    // Avisos fora da resposta critica: falha no WhatsApp nao derruba o pedido.
    await aposPedidoDaLoja(pedido, { pixAutomatico: loja.config.pixAutomatico === true, forma: corpo.forma === 'CARTAO' ? 'CARTAO' : 'PIX' })
      .catch((e) => console.error('[publico/loja] avisos do pedido', e?.message));
    // Depois do pedido o cliente manda no WhatsApp do negocio, com a mensagem pronta.
    const numero = await whatsappDoNegocio(loja.cliente.id).catch(() => null);
    const whatsappUrl = numero ? `https://wa.me/${numero}?text=${encodeURIComponent(mensagemDoPedido(pedido))}` : null;
    res.status(201).json({ token: pedido.tokenPublico, numero: pedido.numero, total: pedido.total, whatsappUrl, mensagem: mensagemDoPedido(pedido) });
  } catch (e) {
    if (e instanceof ErroPedido) {
      return res.status(e.status).json({ erro: e.message, codigo: e.codigo, campos: e.campos, semEstoque: e.semEstoque });
    }
    console.error('[publico/loja/pedidos]', e);
    res.status(500).json({ erro: 'Erro ao enviar o pedido. Tente de novo.' });
  }
});

module.exports = roteador;
module.exports._internos = { paraWaMe, mensagemDoPedido };
