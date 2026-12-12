// =====================================================================
// PEDIDOS — servico (banco + PSP + WhatsApp).
// =====================================================================
// Ciclo:
//   NOVO (loja online) ──aceitar──> AGUARDANDO_PAGAMENTO ──pago──> PAGO ──> ENTREGUE
//        └──────────── marcar como pago (dinheiro na retirada) ──┘
//   NOVO/AGUARDANDO ──cancelar ou 24 h sem pagar──> CANCELADO
//
// Estoque: o pedido em aberto (NOVO ou AGUARDANDO_PAGAMENTO) RESERVA as pecas
// dele (pedidos/reservas.js): vitrine, checkout e bot so oferecem o que sobra,
// entao dois clientes nao compram a ultima peca. A reserva e a soma dos
// pedidos em aberto, nao uma coluna: cancelar ou vencer devolve a peca sem
// mexer em contador. A baixa de verdade (estoqueAtual) so acontece quando vira
// PAGO (venda registrada pelo vendaService, com caixa automatico), na mesma
// transacao em que o pedido deixa de reservar. Como o dinheiro ja entrou, a
// baixa nao trava por falta de estoque (exigirEstoque false): o negocio e
// avisado. Cancelar a VENDA de um pedido pago leva o
// pedido para CANCELADO (VendaController.cancelarVenda). O frete entra no
// valor da venda.
// Numero sequencial por tenant: criado dentro de uma transacao com lock
// advisory proprio do tenant (pedido:<clienteId>), entao dois pedidos
// simultaneos nunca pegam o mesmo numero.
// =====================================================================

const porTelefone = require('../clientesFinais/porTelefone');
const crypto = require('crypto');
const prisma = require('../prisma');
const { cotarEntrega, cotaPeloEndereco } = require('./frete');
const { cotarTransportadoras } = require('../frete/cotacao');
const { criarEnvioDoPedido } = require('../frete/envioService');
const { lerIdOpcao } = require('../frete/envioConfig');
const presentes = require('../services/campanhaPresente');
const { lockClienteAdvisory } = require('../utils/locks');
const { obterOuAbrirSessaoCaixa } = require('../services/caixaAutomatico');
const { criarVenda } = require('../services/vendaService');
const { criarCobranca } = require('../services/pagamentoService');
const { enviarMensagemTenant } = require('../services/mensagemTenant');
const { criarNotificacaoTenant } = require('../utils/notificacoes');
const { reservasDoNegocio } = require('./reservas');
const { umaPorVez } = require('../utils/chaveRepeticao');
const {
  STATUS, podeIr, origensPara, normalizarItens, recalcularPedido, validarContato,
  ErroPedido, textos, linkPedido, brl, HORAS_PARA_EXPIRAR, motivoDoErro,
} = require('./regras');

const MAX_RETENTATIVAS = 5;

function baseUrlPublica() {
  return (process.env.APP_URL_PUBLICA || process.env.VITE_URL_PUBLICA || 'http://localhost:5173').replace(/\/$/, '');
}

function gerarToken() {
  return crypto.randomBytes(18).toString('base64url');
}

/** Quanto o pedido cobra agora: a entrada (aluguel) ou o total. */
function valorACobrar(pedido) {
  const entrada = Number(pedido?.valorEntrada);
  return Number.isFinite(entrada) && entrada > 0 && entrada < Number(pedido.total) ? entrada : Number(pedido.total);
}

async function nomeDoNegocio(clienteId) {
  const c = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { nome: true, brandNome: true } });
  return c?.brandNome || c?.nome || 'loja';
}

/** Proximo numero do tenant. Chamar DENTRO da transacao, depois do lock. */
async function proximoNumero(tx, clienteId) {
  const ultimo = await tx.pedido.findFirst({ where: { clienteId }, orderBy: { numero: 'desc' }, select: { numero: true } });
  return (ultimo?.numero || 0) + 1;
}

async function lockPedidos(tx, clienteId) {
  await lockClienteAdvisory(tx, `pedido:${clienteId}`);
}

/** Variacoes do tenant (com produto) indexadas por id. */
async function carregarVariacoes(client, clienteId, ids) {
  const lista = await client.variacaoProduto.findMany({
    where: { id: { in: ids }, produto: { clienteId } },
    select: {
      id: true, nome: true, preco: true, precoCusto: true, estoqueAtual: true,
      produto: { select: { id: true, nome: true, tipo: true, visibilidade: true, categoriaId: true, temDevolucao: true, entradaPercentual: true, diasParaDevolucaoPadrao: true } },
    },
  });
  return new Map(lista.map((v) => [v.id, v]));
}

/** Lead pelo telefone (regra unica, numero completo) ou cria. Guarda o CPF se veio. */
async function leadDoContato(tx, clienteId, { nome, telefone, cpf }, origem) {
  const { lead: achado } = await porTelefone.acharOuCriarLead({ clienteId, telefone, nome, cpf, origem }, tx);
  if (achado) return achado.id;
  // Telefone sem DDD: nao da pra comparar com seguranca, segue o jeito antigo.
  const candidatos = await tx.lead.findMany({
    where: { clienteId, telefone: { contains: telefone.slice(-8) } },
    select: { id: true, telefone: true, cpf: true },
    take: 20,
  });
  let lead = candidatos.find((l) => String(l.telefone || '').replace(/\D/g, '').slice(-8) === telefone.slice(-8)) || null;
  if (!lead) {
    lead = await tx.lead.create({ data: { clienteId, nome, telefone, cpf: cpf || null, origem, valor: 0 }, select: { id: true, cpf: true } });
  } else if (cpf && !lead.cpf) {
    await tx.lead.update({ where: { id: lead.id }, data: { cpf } });
  }
  return lead.id;
}

/**
 * Cria o pedido. Preco, frete e total recalculados aqui (o corpo so traz
 * variacaoId + quantidade). Estoque conferido ja descontando o que outros
 * pedidos em aberto reservaram; nada e baixado, mas o pedido criado passa a
 * reservar as pecas dele ate ser pago, cancelado ou vencer.
 * @param {{clienteId:string, origem:'CATALOGO'|'WHATSAPP', entrada:Object, config:Object, exigeCpf?:boolean, freteManual?:number|null}} p
 */
async function criarPedido({ clienteId, origem, entrada, config, exigeCpf = false, freteManual = null }) {
  const itensPedidos = normalizarItens(entrada.itens);
  const entrega = entrada.entrega === 'ENTREGA' ? 'ENTREGA' : 'RETIRADA';
  // Transportadora escolhida no checkout ("ME:<servico>"): exige CPF (declaracao de conteudo).
  const servicoEnvio = origem === 'CATALOGO' && entrega === 'ENTREGA' ? lerIdOpcao(entrada.envio) : null;
  const contato = validarContato(entrada, { exigeCpf: exigeCpf || servicoEnvio !== null, entrega });
  // Frete pelo endereco (loja online: km ou regiao): calculado aqui, nunca vem do navegador.
  let freteCalculado = null;
  let opcaoEnvio = null;
  if (servicoEnvio !== null) {
    // Recota no servidor: o valor que o navegador mostrou nao entra na conta.
    if (!contato.enderecoDados) throw new ErroPedido('Informe o endereço de entrega.', { campos: ['endereco'] });
    const cot = await cotarTransportadoras({ clienteId, config, cepDestino: contato.enderecoDados.cep, itens: itensPedidos });
    opcaoEnvio = cot.opcoes.find((o) => o.servicoId === servicoEnvio) || null;
    if (!opcaoEnvio) {
      throw new ErroPedido('Essa forma de envio não está mais disponível pra esse endereço. Escolha outra.', { campos: ['envio'], codigo: 'ENVIO_INDISPONIVEL', status: 409 });
    }
    freteCalculado = opcaoEnvio.valor;
  } else if (origem === 'CATALOGO' && entrega === 'ENTREGA' && config.entregaModo === 'ENVIO') {
    // Loja que entrega por envio: sem transportadora escolhida nao ha frete a cobrar.
    throw new ErroPedido('Escolha a forma de envio pra continuar.', { campos: ['envio'], codigo: 'ENVIO_OBRIGATORIO' });
  } else if (origem === 'CATALOGO' && entrega === 'ENTREGA' && cotaPeloEndereco(config)) {
    const cot = await cotarEntrega(config, contato.enderecoDados || {});
    if (cot.erro) throw new ErroPedido(cot.erro, { campos: ['endereco'], codigo: cot.codigo });
    freteCalculado = cot.valor;
  }
  const regras = {
    entrega,
    aceitaRetirada: origem === 'CATALOGO' ? config.aceitaRetirada !== false : true,
    aceitaEntrega: origem === 'CATALOGO' ? config.aceitaEntrega === true : true,
    freteEntrega: config.freteEntrega,
    pedidoMinimo: origem === 'CATALOGO' ? config.pedidoMinimo : null,
    freteManual: origem === 'CATALOGO' ? freteCalculado : freteManual,
    // Com transportadora o frete gratis ja foi aplicado na cotacao (so na opcao mais barata).
    freteGratisAcima: origem === 'CATALOGO' && !opcaoEnvio ? config.freteGratisAcima : null,
  };

  for (let tentativa = 0; ; tentativa += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        await lockPedidos(tx, clienteId);
        // Reservas ANTES do saldo, nessa ordem: se um pagamento confirmar no
        // meio (o pedido sai da reserva e o saldo cai na mesma transacao), a
        // conta erra pra menos e recusa; na ordem inversa venderia a peca de novo.
        const reservas = await reservasDoNegocio(tx, clienteId);
        // Recalcula DENTRO da transacao: preco e estoque do momento do pedido.
        const variacoes = await carregarVariacoes(tx, clienteId, itensPedidos.map((i) => i.variacaoId));
        for (const v of variacoes.values()) v.estoqueReservado = reservas.get(v.id) || 0;
        const calc = recalcularPedido(itensPedidos, variacoes, regras);
        // Presente de campanha (codigo pessoal): desconto nos produtos ou brinde por R$ 0.
        let uso = null;
        let desconto = 0;
        const codigoPresente = origem === 'CATALOGO' ? presentes.normalizarCodigoPresente(entrada.presente) : '';
        if (codigoPresente) {
          try {
            uso = await presentes.reservarUso(tx, { clienteId, codigo: codigoPresente, telefone: entrada.telefoneVerificado || contato.telefone, origem: 'LOJA' });
          } catch (e) {
            if (e.status === 422) throw new ErroPedido(e.message, { campos: ['presente'], codigo: e.codigo });
            throw e;
          }
          if (uso.presente.tipo === 'DESCONTO') {
            desconto = presentes.descontoSobre(uso.presente, calc.subtotal);
          } else {
            const b = uso.presente.brinde;
            const existe = await tx.variacaoProduto.findFirst({ where: { id: b.variacaoId, produto: { clienteId } }, select: { id: true } });
            if (!existe) throw new ErroPedido('O brinde dessa campanha não está mais disponível.', { campos: ['presente'] });
            calc.itens.push({ variacaoId: b.variacaoId, produtoId: b.produtoId, nome: `${b.nome} (presente)`, quantidade: 1, precoUnitario: 0, brinde: true });
          }
        }
        const leadId = await leadDoContato(tx, clienteId, contato, origem === 'CATALOGO' ? 'CATALOGO_ONLINE' : 'WHATSAPP');
        // Aluguel com entrada: paga agora so a entrada (mais os outros itens e a entrega).
        const entradaAluguel = require('../financeiro/entradaAluguel').dividirEntrada(
          calc.itens.filter((i) => !i.brinde).map((i) => ({ subtotal: i.subtotal, produto: variacoes.get(i.variacaoId)?.produto })),
          { desconto, frete: calc.frete },
        );
        const criado = await tx.pedido.create({
          data: {
            clienteId,
            numero: await proximoNumero(tx, clienteId),
            leadId,
            nomeCliente: contato.nome,
            telefone: contato.telefone,
            itens: calc.itens,
            subtotal: calc.subtotal,
            frete: calc.frete,
            total: Math.max(0, Math.round((calc.total - desconto) * 100) / 100),
            ...(entradaAluguel.temEntrada ? { valorEntrada: entradaAluguel.agora } : {}),
            desconto,
            ...(uso ? { presenteCodigo: uso.envio.codigo } : {}),
            entrega: calc.entrega,
            endereco: contato.endereco,
            ...(contato.enderecoDados ? { enderecoDados: contato.enderecoDados } : {}),
            observacao: contato.observacao,
            origem,
            status: STATUS.NOVO,
            tokenPublico: gerarToken(),
          },
        });
        if (uso) await presentes.registrarResgate(tx, { clienteId, envio: uso.envio, origem: 'LOJA', pedidoId: criado.id, valorDesconto: desconto });
        if (opcaoEnvio) await criarEnvioDoPedido(tx, criado, opcaoEnvio);
        return criado;
      });
    } catch (e) {
      // Colisao de numero/token (nao deveria, por causa do lock) -> tenta de novo.
      if (e?.code === 'P2002' && tentativa < MAX_RETENTATIVAS) continue;
      throw e;
    }
  }
}

/**
 * Foto do primeiro produto do pedido, pra ir junto da mensagem. So foto
 * guardada no nosso storage; qualquer falha devolve null (vai so o texto).
 */
async function fotoDoPedido(pedido) {
  try {
    const item = (Array.isArray(pedido.itens) ? pedido.itens : []).find((i) => i?.variacaoId && !i.brinde);
    if (!item) return null;
    const v = await prisma.variacaoProduto.findFirst({
      where: { id: item.variacaoId, produto: { clienteId: pedido.clienteId } },
      select: { imagemUrl: true, produto: { select: { imagemUrl: true } } },
    });
    const chave = require('../storage/minio').chaveDeUrl(v?.imagemUrl || v?.produto?.imagemUrl || '');
    if (!chave) return null;
    const ext = (chave.split('.').pop() || '').toLowerCase();
    const mime = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' }[ext];
    if (!mime) return null;
    return { chave, tipo: 'IMAGEM', mime, opcional: true };
  } catch (e) {
    console.error(`[pedidos] foto do pedido ${pedido.id}:`, e?.message);
    return null;
  }
}

/** Mensagem pro cliente final; nunca derruba o fluxo. */
async function avisarCliente(pedido, texto, { comFoto = false } = {}) {
  try {
    const midia = comFoto ? await fotoDoPedido(pedido) : null;
    return await enviarMensagemTenant({ clienteId: pedido.clienteId, para: pedido.telefone, texto, tipo: 'conversa', ...(midia ? { midia } : {}) });
  } catch (e) {
    console.error(`[pedidos] falha ao avisar cliente do pedido ${pedido.id}:`, e?.message);
    return { ok: false, motivo: 'FALHA' };
  }
}

async function avisarNegocio(pedido, { titulo, mensagem }) {
  await criarNotificacaoTenant(prisma, {
    clienteId: pedido.clienteId, tipo: 'GENERICA', titulo, mensagem, link: '/app/pedidos', dados: { pedidoId: pedido.id },
  }).catch((e) => console.error('[pedidos] falha ao notificar', e?.message));
}

/**
 * Depois de criar pela loja: avisa o negocio e confirma pro cliente.
 * Com o Pix automatico ligado (e recebimento conectado), o pedido ja sai
 * cobrado: o Pix vai no WhatsApp e aparece na pagina do pedido. Se a
 * cobranca falhar (PSP fora, CPF faltando...), cai no fluxo do aceite.
 */
async function aposPedidoDaLoja(pedido, { pixAutomatico = false, forma = 'PIX' } = {}) {
  const negocio = await nomeDoNegocio(pedido.clienteId);
  if (pixAutomatico && (await recebimentoAtivo(pedido.clienteId))) {
    // Pagamento pela loja: o cliente paga na pagina do pedido, na forma que escolheu.
    const escolhida = forma === 'CARTAO' ? 'CARTAO' : 'PIX';
    let erroCobranca = null;
    if (escolhida === 'PIX') {
      try {
        const r = await aceitarECobrar(pedido);
        await prisma.pedido.updateMany({ where: { id: pedido.id, clienteId: pedido.clienteId }, data: { formaEscolhida: 'PIX', erroCobranca: null } });
        await avisarNegocio(r.pedido, {
          titulo: `Pedido novo #${pedido.numero}`,
          mensagem: `${pedido.nomeCliente} pediu ${brl(pedido.total)} pela loja online. O Pix já foi enviado; o pedido anda sozinho quando o pagamento cair.`,
        });
        return { pixEnviado: true, pedido: r.pedido };
      } catch (e) {
        erroCobranca = motivoDoErro(e);
        console.error(`[pedidos] pix automatico falhou no pedido ${pedido.id}:`, e?.codigo || '', erroCobranca);
      }
    }
    // Cartao escolhido, ou o banco recusou o Pix: o pedido ja fica esperando o
    // pagamento e a pagina dele oferece o cartao e uma nova tentativa de Pix
    // (nada de mandar o cliente combinar no WhatsApp).
    const aberto = await mudarStatus(pedido, STATUS.AGUARDANDO_PAGAMENTO, { formaEscolhida: escolhida, erroCobranca });
    await avisarNegocio(aberto, {
      titulo: `Pedido novo #${pedido.numero}`,
      mensagem: erroCobranca
        ? `${pedido.nomeCliente} pediu ${brl(pedido.total)} pela loja online. O banco não gerou o Pix (${erroCobranca}). O cliente pode pagar com cartão ou tentar o Pix de novo na página do pedido.`
        : `${pedido.nomeCliente} pediu ${brl(pedido.total)} pela loja online e vai pagar com cartão na página do pedido. O pedido anda sozinho quando o pagamento cair.`,
    });
    await avisarCliente(aberto, textos.pagarNaPagina({ pedido: aberto, negocio, link: linkPedido(baseUrlPublica(), aberto.tokenPublico) }), { comFoto: true });
    return { pixEnviado: false, pedido: aberto };
  }
  await avisarNegocio(pedido, {
    titulo: `Pedido novo #${pedido.numero}`,
    mensagem: `${pedido.nomeCliente} pediu ${brl(pedido.total)} pela loja online. Aceite pra mandar o Pix.`,
  });
  await avisarCliente(pedido, textos.recebido({ pedido, negocio, link: linkPedido(baseUrlPublica(), pedido.tokenPublico) }), { comFoto: true });
  return { pixEnviado: false, pedido };
}

async function recebimentoAtivo(clienteId) {
  const c = await prisma.configuracaoPagamento.findUnique({ where: { clienteId }, select: { ativo: true } });
  return c?.ativo === true;
}

/**
 * Gera (ou reaproveita) o Pix de um pedido que ja espera o pagamento, sem
 * mandar mensagem: e o botao "tentar o Pix de novo" da pagina do pedido.
 */
async function gerarPixDoPedido(pedido) {
  // Dois toques no botao (ou duas abas) ao mesmo tempo viram UM Pix: o segundo
  // espera o primeiro e recebe o mesmo.
  return umaPorVez(`pix-pedido:${pedido.id}`, () => gerarPixDoPedidoSemTrava(pedido));
}

async function gerarPixDoPedidoSemTrava(pedido) {
  if (pedido.status !== STATUS.AGUARDANDO_PAGAMENTO) {
    throw new ErroPedido('Esse pedido não está esperando pagamento.', { status: 409, codigo: 'TRANSICAO_INVALIDA' });
  }
  const atual = pedido.cobrancaId
    ? await prisma.cobranca.findFirst({ where: { id: pedido.cobrancaId, clienteId: pedido.clienteId } })
    : null;
  if (atual && atual.status === 'PENDENTE' && atual.metodo === 'PIX' && atual.qrCode) return atual;
  const negocio = await nomeDoNegocio(pedido.clienteId);
  try {
    const cobranca = await criarCobranca({
      clienteId: pedido.clienteId, origem: 'PEDIDO', refId: pedido.id, valor: valorACobrar(pedido), metodo: 'PIX',
      descricao: `Pedido #${pedido.numero} — ${negocio}`.slice(0, 120),
      pagador: await pagadorDoPedido(pedido),
    });
    await prisma.pedido.updateMany({
      where: { id: pedido.id, clienteId: pedido.clienteId, status: STATUS.AGUARDANDO_PAGAMENTO },
      data: { cobrancaId: cobranca.id, linkPagamento: cobranca.linkUrl || null, erroCobranca: null },
    });
    return cobranca;
  } catch (e) {
    const motivo = motivoDoErro(e);
    console.error(`[pedidos] nova tentativa de pix falhou no pedido ${pedido.id}:`, e?.codigo || '', motivo);
    await prisma.pedido.updateMany({ where: { id: pedido.id, clienteId: pedido.clienteId }, data: { erroCobranca: motivo } });
    throw e;
  }
}

async function pedidoDoTenant(clienteId, id) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return prisma.pedido.findFirst({ where: { id, clienteId } });
}

/**
 * Muda o status so se ainda estiver num status de origem valido (atomico:
 * dois cliques/um webhook ao mesmo tempo, so um passa).
 */
async function mudarStatus(pedido, para, dadosExtras = {}) {
  if (!podeIr(pedido.status, para)) {
    throw new ErroPedido('Esse pedido não pode mais ir para esse passo.', { status: 409, codigo: 'TRANSICAO_INVALIDA' });
  }
  const r = await prisma.pedido.updateMany({
    where: { id: pedido.id, clienteId: pedido.clienteId, status: { in: origensPara(para) } },
    data: { status: para, ...dadosExtras },
  });
  if (r.count === 0) throw new ErroPedido('O pedido mudou enquanto você mexia. Atualize a tela.', { status: 409, codigo: 'TRANSICAO_INVALIDA' });
  return prisma.pedido.findUnique({ where: { id: pedido.id } });
}

/** Pagador pro PSP (o Asaas pede CPF): vem do lead do pedido. */
async function pagadorDoPedido(pedido) {
  const lead = pedido.leadId
    ? await prisma.lead.findFirst({ where: { id: pedido.leadId, clienteId: pedido.clienteId }, select: { cpf: true, email: true } })
    : null;
  return { nome: pedido.nomeCliente, telefone: pedido.telefone, cpfCnpj: lead?.cpf || undefined, email: lead?.email || undefined };
}

/**
 * Aceita o pedido: cria a cobranca no PSP do tenant (origem PEDIDO,
 * refId = pedido.id), guarda o link e manda no WhatsApp do cliente.
 * Serve tambem pra "reenviar cobranca" (gera uma nova se a anterior caiu).
 */
async function aceitarECobrar(pedido, { metodo = 'PIX' } = {}) {
  // Aceitar ou reenviar clicado duas vezes: uma cobranca e uma mensagem so.
  return umaPorVez(`cobrar-pedido:${pedido.id}`, () => aceitarECobrarSemTrava(pedido, { metodo }));
}

async function aceitarECobrarSemTrava(pedido, { metodo = 'PIX' } = {}) {
  if (!podeIr(pedido.status, STATUS.AGUARDANDO_PAGAMENTO)) {
    throw new ErroPedido('Esse pedido não está esperando pagamento.', { status: 409, codigo: 'TRANSICAO_INVALIDA' });
  }
  const negocio = await nomeDoNegocio(pedido.clienteId);

  // Reaproveita a cobranca pendente (reenvio) em vez de gerar outra.
  let cobranca = pedido.cobrancaId
    ? await prisma.cobranca.findFirst({ where: { id: pedido.cobrancaId, clienteId: pedido.clienteId } })
    : null;
  if (!cobranca || cobranca.status !== 'PENDENTE') {
    cobranca = await criarCobranca({
      clienteId: pedido.clienteId,
      origem: 'PEDIDO',
      refId: pedido.id,
      valor: valorACobrar(pedido),
      metodo: metodo === 'LINK' ? 'LINK' : 'PIX',
      descricao: `Pedido #${pedido.numero} — ${negocio}`.slice(0, 120),
      pagador: await pagadorDoPedido(pedido),
    });
  }

  const atualizado = await mudarStatus(pedido, STATUS.AGUARDANDO_PAGAMENTO, {
    cobrancaId: cobranca.id,
    linkPagamento: cobranca.linkUrl || null,
  });
  const link = linkPedido(baseUrlPublica(), atualizado.tokenPublico);
  const texto = textos.cobranca({ pedido: atualizado, negocio, link, pix: cobranca.qrCode });
  const envio = await avisarCliente(atualizado, texto, { comFoto: true });
  return { pedido: atualizado, cobranca, mensagem: texto, whatsapp: envio };
}

/**
 * Registra a Venda do pedido (baixa estoque, lancamento, caixa) e marca PAGO.
 * Idempotente: se o pedido ja tem venda, nao faz nada.
 * @param {{automatico?:boolean, metodoPagamento?:string}} opcoes
 *   automatico = veio do PSP (abre o caixa sempre, mesmo com caixa
 *   automatico desligado: o dinheiro ja entrou). Manual respeita a escolha.
 * @returns {Promise<{pedido:Object, venda:Object|null, jaPago:boolean, estoqueInsuficiente:boolean}>}
 */
async function registrarPagamento(pedidoId, clienteId, { automatico = false, metodoPagamento = 'PIX' } = {}) {
  for (let tentativa = 0; ; tentativa += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        // Mesmo lock do caixa: serializa com abertura/fechamento e com outra
        // confirmacao do mesmo tenant.
        await lockClienteAdvisory(tx, clienteId);
        const pedido = await tx.pedido.findFirst({ where: { id: pedidoId, clienteId } });
        if (!pedido) throw new ErroPedido('Pedido não encontrado.', { status: 404, codigo: 'NAO_ENCONTRADO' });
        if (pedido.vendaId) return { pedido, venda: null, jaPago: true, estoqueInsuficiente: false };
        // Pagamento automatico chega mesmo num pedido cancelado/expirado (o
        // Pix ainda valia): o dinheiro e real, entao registra do mesmo jeito.
        if (!automatico && !podeIr(pedido.status, STATUS.PAGO)) {
          throw new ErroPedido('Esse pedido não pode ser marcado como pago.', { status: 409, codigo: 'TRANSICAO_INVALIDA' });
        }

        let sessao;
        if (automatico) {
          sessao = (await obterOuAbrirSessaoCaixa(tx, clienteId, { motivo: 'Aberto automaticamente ao confirmar o pagamento de um pedido.' })).sessao;
        } else {
          sessao = await tx.sessaoCaixa.findFirst({ where: { clienteId, status: 'ABERTA' }, orderBy: { abertaEm: 'desc' } });
          if (!sessao) {
            const cfg = await tx.cliente.findUnique({ where: { id: clienteId }, select: { caixaAutomatico: true } });
            if (!cfg?.caixaAutomatico) {
              throw new ErroPedido('Abra o caixa antes de marcar como pago. Ele fica em Financeiro · Caixa.', { status: 409, codigo: 'CAIXA_FECHADO' });
            }
            sessao = (await obterOuAbrirSessaoCaixa(tx, clienteId)).sessao;
          }
        }

        const itens = Array.isArray(pedido.itens) ? pedido.itens : [];
        const variacoes = await carregarVariacoes(tx, clienteId, itens.map((i) => i.variacaoId));
        let estoqueInsuficiente = false;
        const itensValidados = [];
        for (const it of itens) {
          const v = variacoes.get(it.variacaoId);
          if (!v) continue; // variacao apagada depois do pedido: nao tem o que baixar
          const qtd = Number(it.quantidade) || 0;
          if (qtd <= 0) continue;
          if (v.produto.tipo === 'FISICO' && v.estoqueAtual < qtd) estoqueInsuficiente = true;
          // Preco congelado no pedido: e o que o cliente pagou.
          const preco = Number(it.precoUnitario) || 0;
          // Aluguel pela loja: a devolucao e esperada no prazo padrao do produto.
          const dias = v.produto.temDevolucao ? Number(v.produto.diasParaDevolucaoPadrao) || 0 : 0;
          itensValidados.push({
            variacao: v, quantidade: qtd, precoUnitario: preco, subtotal: Math.round(preco * qtd * 100) / 100,
            ...(dias > 0 ? { dataDevolucao: new Date(Date.now() + dias * 24 * 3600 * 1000) } : {}),
          });
        }
        if (itensValidados.length === 0) {
          throw new ErroPedido('Os produtos deste pedido foram apagados do catálogo. Registre a venda pela tela de Vendas.', { status: 409, codigo: 'SEM_ITENS' });
        }

        const resultado = await criarVenda({
          clienteId,
          sessaoCaixaId: sessao.id,
          itensValidados,
          leadId: pedido.leadId,
          metodoPagamento,
          descricaoVenda: `Pedido #${pedido.numero} (${pedido.origem === 'CATALOGO' ? 'loja online' : 'WhatsApp'})`,
          exigirEstoque: false, // ja pago: registra e avisa (estoqueInsuficiente)
          // Presente/desconto do pedido: a venda vale o que o cliente pagou.
          descontoExtra: Math.max(0, Number(pedido.desconto) || 0),
          // Pagou so a entrada do aluguel: o restante vira conta a receber.
          valorRestante: Math.max(0, Math.round((Number(pedido.total) - valorACobrar(pedido)) * 100) / 100),
          tx,
        });

        // Frete entra no caixa como receita propria da mesma venda.
        if (pedido.frete > 0) {
          await tx.lancamentoFinanceiro.create({
            data: {
              clienteId,
              leadId: pedido.leadId || null,
              vendaId: resultado.venda.id,
              sessaoCaixaId: sessao.id,
              descricao: `Entrega do pedido #${pedido.numero} (venda #${resultado.venda.numero})`,
              valor: pedido.frete,
              tipo: 'RECEITA',
              status: 'PAGO',
              dataVencimento: new Date(),
              dataPagamento: new Date(),
            },
          });
          // O valor da venda e o que o cliente pagou (produtos + entrega), pra
          // bater com a soma dos lancamentos e com os relatorios.
          resultado.venda = await tx.venda.update({
            where: { id: resultado.venda.id },
            data: { valor: Math.round((Number(resultado.venda.valor) + Number(pedido.frete)) * 100) / 100 },
          });
        }

        const atualizado = await tx.pedido.update({
          where: { id: pedido.id },
          data: { status: STATUS.PAGO, pagoEm: new Date(), vendaId: resultado.venda.id, canceladoEm: null },
        });
        return { pedido: atualizado, venda: resultado.venda, jaPago: false, estoqueInsuficiente, estavaCancelado: pedido.status === STATUS.CANCELADO };
      });
    } catch (e) {
      if (e?.code === 'P2002' && tentativa < MAX_RETENTATIVAS) continue; // numero da venda colidiu
      throw e;
    }
  }
}

/** Efeitos depois do pagamento (fora da transacao). */
async function aposPagamento(resultado, { automatico }) {
  const { pedido, venda, estoqueInsuficiente, estavaCancelado } = resultado;
  if (!venda) return;
  // Pix, link ou tentativa de cartao que sobraram abertos: o pedido ja esta
  // pago, entao nao podem ficar em "Aguardando" nem virar "Vencida".
  await require('../services/cobrancasAbertas')
    .cancelarCobrancasAbertas({ clienteId: pedido.clienteId, origem: 'PEDIDO', refId: pedido.id })
    .catch((e) => console.error('[pedidos/pago] cobrancas', pedido.id, e?.message));
  await avisarCliente(pedido, textos.pago({ pedido }));
  await avisarNegocio(pedido, {
    titulo: `Pedido #${pedido.numero} pago`,
    mensagem: valorACobrar(pedido) < Number(pedido.total)
      ? `${automatico ? 'Entrada confirmada' : 'Entrada marcada como paga'}: ${brl(valorACobrar(pedido))} de ${brl(pedido.total)}. Faltam ${brl(Number(pedido.total) - valorACobrar(pedido))}, que você recebe na retirada (abra a venda #${venda.numero} em Vendas). Pode separar.`
      : `${automatico ? 'Pagamento confirmado' : 'Marcado como pago'}: ${brl(pedido.total)}. Venda #${venda.numero} lançada e estoque baixado. Pode separar.`,
  });
  // Pix que caiu sozinho = venda nova: avisa o dono por e-mail (se ligado).
  if (automatico) await require('./emailVendaPaga').enviarEmailVendaPaga(pedido);
  if (estoqueInsuficiente) {
    await avisarNegocio(pedido, {
      titulo: 'Pedido pago com estoque insuficiente',
      mensagem: `O pedido #${pedido.numero} foi pago, mas um ou mais itens já estavam abaixo do vendido. Confira o estoque.`,
    });
  }
  if (estavaCancelado) {
    await avisarNegocio(pedido, {
      titulo: 'Pagamento de pedido cancelado',
      mensagem: `O pedido #${pedido.numero} estava cancelado, mas o cliente pagou. Ele voltou para "Pago · separar".`,
    });
  }
}

async function marcarComoPago(pedido, { metodoPagamento = 'DINHEIRO' } = {}) {
  const metodo = ['DINHEIRO', 'PIX', 'CREDITO', 'DEBITO'].includes(metodoPagamento) ? metodoPagamento : 'DINHEIRO';
  const r = await registrarPagamento(pedido.id, pedido.clienteId, { automatico: false, metodoPagamento: metodo });
  if (r.jaPago) throw new ErroPedido('Esse pedido já está pago.', { status: 409, codigo: 'JA_PAGO' });
  await aposPagamento(r, { automatico: false });
  return r;
}

async function entregar(pedido, { texto = null } = {}) {
  const atualizado = await mudarStatus(pedido, STATUS.ENTREGUE, { entregueEm: new Date() });
  await avisarCliente(atualizado, texto || textos.entregue({ pedido: atualizado }));
  return atualizado;
}

async function cancelar(pedido, { motivo, avisar = true, expirou = false } = {}) {
  const atualizado = await mudarStatus(pedido, STATUS.CANCELADO, {
    canceladoEm: new Date(),
    observacao: motivo ? `${pedido.observacao ? `${pedido.observacao}\n` : ''}Cancelado: ${motivo}`.slice(0, 600) : pedido.observacao,
  });
  // A cobranca do pedido nao pode continuar "Aguardando" (nem pagavel).
  await require('../services/cobrancasAbertas')
    .cancelarCobrancasAbertas({ clienteId: pedido.clienteId, origem: 'PEDIDO', refId: pedido.id })
    .catch((e) => console.error('[pedidos/cancelar] cobrancas', pedido.id, e?.message));
  if (avisar) {
    await avisarCliente(atualizado, expirou ? textos.expirado({ pedido: atualizado }) : textos.cancelado({ pedido: atualizado, motivo }));
  }
  return atualizado;
}

/** Cancela quem passou de 24 h sem pagar. Devolve quantos expiraram. */
async function expirarPedidosVencidos({ agora = new Date(), limite = 200 } = {}) {
  const corte = new Date(agora.getTime() - HORAS_PARA_EXPIRAR * 3600 * 1000);
  const vencidos = await prisma.pedido.findMany({
    where: { status: { in: [STATUS.NOVO, STATUS.AGUARDANDO_PAGAMENTO] }, criadoEm: { lt: corte } },
    orderBy: { criadoEm: 'asc' },
    take: limite,
  });
  let expirados = 0;
  for (const p of vencidos) {
    try {
      await cancelar(p, { motivo: `sem pagamento em ${HORAS_PARA_EXPIRAR} horas`, expirou: true });
      expirados += 1;
    } catch (e) {
      if (e?.codigo !== 'TRANSICAO_INVALIDA') console.error(`[pedidos/expirar] ${p.id}:`, e?.message);
    }
  }
  return { expirados };
}

module.exports = {
  valorACobrar,
  criarPedido,
  aposPedidoDaLoja,
  aceitarECobrar,
  gerarPixDoPedido,
  registrarPagamento,
  aposPagamento,
  marcarComoPago,
  entregar,
  cancelar,
  expirarPedidosVencidos,
  pedidoDoTenant,
  proximoNumero,
  carregarVariacoes,
  baseUrlPublica,
  nomeDoNegocio,
  avisarCliente,
  avisarNegocio,
};
