// Envio por transportadora: compra da etiqueta, impressao, cancelamento e os
// avisos de rastreio (webhook). O dinheiro do frete sai do saldo do LOJISTA
// no Melhor Envio; o Sellergy so manda as ordens com o token dele.
//
// Travas:
//   - etiqueta so depois do pedido PAGO;
//   - compra "reivindicada" no banco (updateMany atomico): dois cliques ou
//     duas abas nao compram duas etiquetas;
//   - o id do envio no provedor e gravado ANTES de pagar: se algo cair no
//     meio, a proxima tentativa continua o mesmo envio em vez de criar outro;
//   - se o frete ficou mais caro que na cotacao, nao compra sem o lojista ver.
const prisma = require('../prisma');
const me = require('../adapters/frete/melhorEnvio');
const { ErroFrete, PROVEDOR, tokenDoTenant, marcarReconectar } = require('./integracao');
const { cotarTransportadoras } = require('./cotacao');

const ST = Object.freeze({
  A_ETIQUETAR: 'A_ETIQUETAR', COMPRANDO: 'COMPRANDO', ERRO_COMPRA: 'ERRO_COMPRA', ETIQUETA_PRONTA: 'ETIQUETA_PRONTA',
  POSTADO: 'POSTADO', EM_TRANSITO: 'EM_TRANSITO', ENTREGUE: 'ENTREGUE', PROBLEMA: 'PROBLEMA', CANCELADO: 'CANCELADO',
});
// Ordem do caminho: um aviso atrasado nunca faz o envio "voltar".
const ORDEM = { A_ETIQUETAR: 0, ERRO_COMPRA: 0, COMPRANDO: 1, ETIQUETA_PRONTA: 2, POSTADO: 3, EM_TRANSITO: 4, PROBLEMA: 4, ENTREGUE: 5 };
const COMPRA_TRAVADA_MS = 3 * 60 * 1000;
const MAX_EVENTOS = 30;
const centavos = (v) => Math.round(Number(v) * 100) / 100;

/** Evento do webhook -> status do envio (null = so registra). PURA. */
function statusDoEvento(evento) {
  switch (evento) {
    case 'order.generated': return ST.ETIQUETA_PRONTA;
    case 'order.posted': return ST.POSTADO;
    case 'order.received': return ST.EM_TRANSITO;
    case 'order.delivered': return ST.ENTREGUE;
    case 'order.undelivered': case 'order.paused': case 'order.suspended': return ST.PROBLEMA;
    case 'order.cancelled': return ST.CANCELADO;
    default: return null;
  }
}

/** Pode sair de `de` pra `para` por aviso da transportadora? PURA. */
function podeAvancar(de, para) {
  if (de === ST.ENTREGUE || de === ST.CANCELADO) return false;
  if (para === ST.CANCELADO) return (ORDEM[de] ?? 0) <= ORDEM.ETIQUETA_PRONTA;
  if (para === ST.PROBLEMA) return (ORDEM[de] ?? 0) >= ORDEM.ETIQUETA_PRONTA;
  if (de === ST.PROBLEMA) return ORDEM[para] >= ORDEM.EM_TRANSITO;
  return (ORDEM[para] ?? -1) > (ORDEM[de] ?? 0);
}

function linkRastreio(codigo) {
  return codigo ? `https://www.melhorrastreio.com.br/rastreio/${encodeURIComponent(codigo)}` : null;
}

/** Envio como a tela do lojista ve (sem nada do provedor alem do necessario). */
function envioParaTela(e) {
  if (!e) return null;
  return {
    status: e.status, servicoNome: e.servicoNome, transportadora: e.transportadora,
    logo: e.transportadoraId ? `/publico/loja/logo-transportadora/${e.transportadoraId}` : null,
    valorCobrado: e.valorCobrado, custoCotado: e.custoCotado, custoEtiqueta: e.custoEtiqueta, prazoDias: e.prazoDias,
    volumes: e.volumes, protocolo: e.protocolo, rastreio: e.rastreio, linkRastreio: linkRastreio(e.rastreio), erro: e.erro,
    compradoEm: e.compradoEm, impressoEm: e.impressoEm, impressoes: e.impressoes, postadoEm: e.postadoEm, entregueEm: e.entregueEm,
    eventos: Array.isArray(e.eventos) ? e.eventos : [],
  };
}

/** Cria o Envio junto do pedido (dentro da transacao do pedido). */
async function criarEnvioDoPedido(tx, pedido, opcao) {
  return tx.envio.create({
    data: {
      clienteId: pedido.clienteId, pedidoId: pedido.id, provedor: PROVEDOR,
      servicoId: opcao.servicoId, servicoNome: opcao.nome, transportadora: opcao.transportadora, transportadoraId: opcao.transportadoraId,
      valorCobrado: pedido.frete, custoCotado: opcao.custo, prazoDias: opcao.prazoDias, volumes: opcao.volumes,
    },
  });
}

async function envioDoPedido(pedido) {
  return prisma.envio.findFirst({ where: { pedidoId: pedido.id, clienteId: pedido.clienteId } });
}

async function registrarErro(envio, mensagem) {
  await prisma.envio.updateMany({ where: { id: envio.id, status: ST.COMPRANDO }, data: { status: ST.ERRO_COMPRA, erro: String(mensagem).slice(0, 240) } });
}

function destinatarioDoPedido(pedido, cpf) {
  const e = pedido.enderecoDados || {};
  return {
    nome: pedido.nomeCliente, telefone: String(pedido.telefone || '').replace(/^55(?=\d{10,11}$)/, ''), documento: cpf,
    rua: e.rua, numero: e.semNumero ? 'S/N' : e.numero, complemento: [e.semNumero ? `Qd ${e.quadra} Lt ${e.lote}` : null, e.complemento].filter(Boolean).join(' ') || null,
    bairro: e.bairro, cidade: e.cidade, uf: e.uf, cep: e.cep, referencia: e.referencia,
  };
}

/**
 * Compra e gera a etiqueta do pedido.
 * @param {Object} pedido
 * @param {{ custoConfirmado?: number|null }} [o]  valor que o lojista ja viu e aceitou (quando o frete subiu)
 * @throws {ErroFrete} PRECO_MUDOU | SALDO_INSUFICIENTE | FRETE_RECONECTAR | ...
 */
async function comprarEtiqueta(pedido, { custoConfirmado = null } = {}) {
  if (pedido.status !== 'PAGO') throw new ErroFrete('A etiqueta só pode ser comprada depois do pedido pago.', { status: 409, codigo: 'PEDIDO_NAO_PAGO' });
  let envio = await envioDoPedido(pedido);
  if (!envio) throw new ErroFrete('Esse pedido não é de transportadora.', { status: 409, codigo: 'SEM_ENVIO' });

  // Reivindica a compra (atomico). COMPRANDO parado ha minutos = tentativa que caiu.
  const tomou = await prisma.envio.updateMany({
    where: {
      id: envio.id,
      OR: [{ status: { in: [ST.A_ETIQUETAR, ST.ERRO_COMPRA] } }, { status: ST.COMPRANDO, atualizadoEm: { lt: new Date(Date.now() - COMPRA_TRAVADA_MS) } }],
    },
    data: { status: ST.COMPRANDO, erro: null },
  });
  if (tomou.count === 0) {
    throw new ErroFrete(envio.status === ST.COMPRANDO ? 'A compra dessa etiqueta já está em andamento. Aguarde um instante.' : 'Esse pedido já tem etiqueta.', { status: 409, codigo: 'ETIQUETA_EM_ANDAMENTO' });
  }

  try {
    const token = await tokenDoTenant(pedido.clienteId);
    let idExterno = envio.idExterno;
    let situacao = null;
    if (idExterno) {
      // Tentativa anterior chegou a criar o envio: continua de onde parou.
      situacao = await me.consultar(token, idExterno).catch(() => null);
      if (!situacao || ['canceled', 'cancelled', 'expired'].includes(situacao.status)) { idExterno = null; situacao = null; }
    }

    let custo = envio.custoEtiqueta;
    if (!idExterno) {
      const config = await prisma.configuracaoCatalogo.findUnique({ where: { clienteId: pedido.clienteId } });
      const itens = (Array.isArray(pedido.itens) ? pedido.itens : []).filter((i) => !i.brinde).map((i) => ({ variacaoId: i.variacaoId, quantidade: i.quantidade }));
      const cot = await cotarTransportadoras({ clienteId: pedido.clienteId, config: { ...config, freteGratisAcima: null }, cepDestino: pedido.enderecoDados?.cep, itens, semCache: true });
      const opcao = cot.opcoes.find((o) => o.servicoId === envio.servicoId);
      if (!opcao) {
        throw new ErroFrete(`${envio.transportadora} ${envio.servicoNome} não está disponível pra esse endereço agora. Tente de novo em instantes.`, { status: 409, codigo: 'SERVICO_INDISPONIVEL' });
      }
      const aceito = Math.max(envio.custoCotado, Number(custoConfirmado) || 0);
      if (opcao.custo > aceito + 0.009) {
        await prisma.envio.updateMany({ where: { id: envio.id, status: ST.COMPRANDO }, data: { status: ST.A_ETIQUETAR } });
        throw new ErroFrete('O frete ficou mais caro que na cotação.', {
          status: 409, codigo: 'PRECO_MUDOU', extra: { custoAtual: opcao.custo, custoCotado: envio.custoCotado, valorCobrado: envio.valorCobrado },
        });
      }
      // Saldo (melhor esforco: se a consulta falhar, o checkout decide).
      const saldo = await me.saldo(token).catch(() => null);
      if (saldo !== null && saldo + 0.009 < opcao.custo) {
        throw new ErroFrete(`Falta saldo no Melhor Envio: a etiqueta custa R$ ${opcao.custo.toFixed(2).replace('.', ',')} e você tem R$ ${saldo.toFixed(2).replace('.', ',')}.`, {
          status: 409, codigo: 'SALDO_INSUFICIENTE', extra: { saldo, custo: opcao.custo, falta: centavos(opcao.custo - saldo) },
        });
      }
      const lead = pedido.leadId ? await prisma.lead.findFirst({ where: { id: pedido.leadId, clienteId: pedido.clienteId }, select: { cpf: true } }) : null;
      if (!lead?.cpf) throw new ErroFrete('Falta o CPF do cliente: a transportadora exige na declaração de conteúdo. Complete no cadastro do cliente.', { status: 422, codigo: 'SEM_CPF' });
      const criado = await me.adicionarAoCarrinho(token, {
        servicoId: envio.servicoId,
        remetente: config.envioConfig.remetente,
        destinatario: destinatarioDoPedido(pedido, lead.cpf),
        itens: (pedido.itens || []).map((i) => ({ nome: i.nome, quantidade: i.quantidade, valor: Number(i.precoUnitario) || 0 })),
        volumes: opcao.volumes,
        valorDeclarado: cot.valorDeclarado || 0,
        referencia: `Pedido ${pedido.numero}`,
      });
      idExterno = criado.id;
      custo = criado.preco || opcao.custo;
      // Grava ja: daqui pra frente qualquer queda continua ESTE envio.
      await prisma.envio.update({ where: { id: envio.id }, data: { idExterno, protocolo: criado.protocolo, custoEtiqueta: custo, volumes: opcao.volumes } });
    }

    if (!situacao || situacao.status === 'pending') await me.comprar(token, idExterno);
    if (!situacao || ['pending', 'released'].includes(situacao.status)) await me.gerar(token, idExterno);
    const final = await me.consultar(token, idExterno).catch(() => null);

    // Custo da etiqueta entra no financeiro como despesa paga (saiu do saldo do Melhor Envio, nao do caixa).
    let despesaId = envio.despesaId;
    if (!despesaId && custo > 0) {
      const agora = new Date();
      const desp = await prisma.lancamentoFinanceiro.create({
        data: {
          clienteId: pedido.clienteId, vendaId: pedido.vendaId || null, leadId: pedido.leadId || null,
          descricao: `Etiqueta de envio do pedido #${pedido.numero} (${envio.transportadora} ${envio.servicoNome})`,
          valor: custo, tipo: 'DESPESA', status: 'PAGO', dataVencimento: agora, dataPagamento: agora,
        },
        select: { id: true },
      }).catch((e) => { console.error('[frete] despesa da etiqueta', e?.message); return null; });
      despesaId = desp?.id || null;
    }
    envio = await prisma.envio.update({
      where: { id: envio.id },
      data: { status: ST.ETIQUETA_PRONTA, erro: null, compradoEm: new Date(), custoEtiqueta: custo, rastreio: final?.rastreio || null, despesaId },
    });
    return envio;
  } catch (e) {
    if (e instanceof ErroFrete) {
      if (e.codigo !== 'PRECO_MUDOU') await registrarErro(envio, e.message);
      throw e;
    }
    if (e?.status === 401) await marcarReconectar(pedido.clienteId);
    const msg = e instanceof me.ErroMelhorEnvio ? e.message : 'Não deu pra comprar a etiqueta agora.';
    if (!(e instanceof me.ErroMelhorEnvio)) console.error('[frete/comprar]', pedido.id, e?.message);
    await registrarErro(envio, msg);
    const semSaldo = /saldo/i.test(msg);
    throw new ErroFrete(semSaldo ? 'Falta saldo no Melhor Envio pra comprar essa etiqueta.' : `O Melhor Envio não gerou a etiqueta: ${msg}`, {
      status: 409, codigo: semSaldo ? 'SALDO_INSUFICIENTE' : e?.status === 401 ? 'FRETE_RECONECTAR' : 'COMPRA_FALHOU',
    });
  }
}

/**
 * PDF da etiqueta (ou da DACE). Reimprimir nunca compra outra: e o mesmo arquivo.
 * @returns {Promise<{ pdf: Buffer } | { link: string }>}  link = pagina do Melhor Envio (quando o arquivo nao sai)
 */
async function pdfDaEtiqueta(pedido, { dace = false } = {}) {
  const envio = await envioDoPedido(pedido);
  const comEtiqueta = envio && envio.idExterno && [ST.ETIQUETA_PRONTA, ST.POSTADO, ST.EM_TRANSITO, ST.PROBLEMA].includes(envio.status);
  if (!comEtiqueta) throw new ErroFrete('Esse pedido ainda não tem etiqueta.', { status: 409, codigo: 'SEM_ETIQUETA' });
  const token = await tokenDoTenant(pedido.clienteId);
  let saida;
  try {
    saida = { pdf: await me.baixarPdf(token, envio.idExterno, { dace }) };
  } catch (e) {
    if (e?.status === 401) { await marcarReconectar(pedido.clienteId); throw new ErroFrete('A conexão com o Melhor Envio venceu. Conecte a conta de novo.', { status: 409, codigo: 'FRETE_RECONECTAR' }); }
    if (dace) throw new ErroFrete('A declaração de conteúdo ainda não está disponível. Tente de novo em instantes.', { status: 409, codigo: 'DACE_INDISPONIVEL' });
    // Sem arquivo (acontece no ambiente de teste): abre a pagina de impressao do Melhor Envio.
    saida = { link: await me.linkDeImpressao(token, [envio.idExterno]).catch(() => { throw new ErroFrete('Não deu pra buscar a etiqueta agora. Tente de novo.', { status: 409, codigo: 'ETIQUETA_INDISPONIVEL' }); }) };
  }
  if (!dace) await prisma.envio.update({ where: { id: envio.id }, data: { impressoEm: new Date(), impressoes: { increment: 1 } } }).catch(() => {});
  return saida;
}

/** Cancela a etiqueta antes da postagem. O valor volta pro saldo do lojista (no prazo do Melhor Envio). */
async function cancelarEtiqueta(pedido, { motivo } = {}) {
  const envio = await envioDoPedido(pedido);
  if (!envio || !envio.idExterno || envio.status !== ST.ETIQUETA_PRONTA) {
    throw new ErroFrete('Só dá pra cancelar a etiqueta antes de postar.', { status: 409, codigo: 'NAO_CANCELAVEL' });
  }
  const token = await tokenDoTenant(pedido.clienteId);
  try {
    if (!(await me.podeCancelar(token, envio.idExterno))) throw new ErroFrete('A transportadora não deixa mais cancelar essa etiqueta.', { status: 409, codigo: 'NAO_CANCELAVEL' });
    await me.cancelar(token, envio.idExterno, motivo || `Pedido ${pedido.numero}`);
  } catch (e) {
    if (e instanceof ErroFrete) throw e;
    if (e?.status === 401) await marcarReconectar(pedido.clienteId);
    throw new ErroFrete(`O Melhor Envio não cancelou a etiqueta: ${e instanceof me.ErroMelhorEnvio ? e.message : 'tente de novo.'}`, { status: 409, codigo: 'CANCELAMENTO_FALHOU' });
  }
  if (envio.despesaId) {
    await prisma.lancamentoFinanceiro.updateMany({
      where: { id: envio.despesaId, clienteId: pedido.clienteId },
      data: { status: 'CANCELADO', dataCancelamento: new Date(), motivoCancelamento: 'Etiqueta de envio cancelada' },
    }).catch((e) => console.error('[frete] estorno da despesa', e?.message));
  }
  // Volta pro comeco: da pra comprar outra etiqueta pro mesmo pedido.
  return prisma.envio.update({
    where: { id: envio.id },
    data: { status: ST.A_ETIQUETAR, idExterno: null, protocolo: null, rastreio: null, custoEtiqueta: null, despesaId: null, compradoEm: null, impressoEm: null, impressoes: 0, erro: null },
  });
}

/**
 * Aviso do Melhor Envio (ja com a assinatura conferida pela rota).
 * Idempotente: repetir o mesmo evento nao muda nada.
 */
async function processarWebhook(corpo) {
  const evento = typeof corpo?.event === 'string' ? corpo.event : '';
  const id = typeof corpo?.data?.id === 'string' ? corpo.data.id : '';
  if (!/^order\.[a-z]+$/.test(evento) || !/^[0-9a-f-]{36}$/i.test(id)) return { ignorado: 'evento sem envio' };
  const envio = await prisma.envio.findFirst({ where: { provedor: PROVEDOR, idExterno: id } });
  if (!envio) return { ignorado: 'envio desconhecido' };

  const para = statusDoEvento(evento);
  const rastreio = [corpo.data.tracking, corpo.data.self_tracking].find((x) => typeof x === 'string' && /^[A-Za-z0-9-]{6,40}$/.test(x)) || null;
  const eventos = [...(Array.isArray(envio.eventos) ? envio.eventos : []), { quando: new Date().toISOString(), evento }].slice(-MAX_EVENTOS);
  const avanca = para && podeAvancar(envio.status, para);
  const data = { eventos, ...(rastreio && !envio.rastreio ? { rastreio } : {}) };
  if (avanca) {
    data.status = para;
    if (para === ST.POSTADO) data.postadoEm = new Date();
    if (para === ST.ENTREGUE) data.entregueEm = new Date();
    if (para === ST.CANCELADO) data.canceladoEm = new Date();
  }
  // So aplica se o status ainda e o que foi lido (dois avisos ao mesmo tempo).
  const r = await prisma.envio.updateMany({ where: { id: envio.id, status: envio.status }, data });
  if (r.count === 0 || !avanca) return { ok: true, aplicado: false };

  const pedido = await prisma.pedido.findFirst({ where: { id: envio.pedidoId, clienteId: envio.clienteId } });
  if (!pedido) return { ok: true, aplicado: true };
  const pedidos = require('../pedidos/pedidoService');
  const codigo = rastreio || envio.rastreio;
  try {
    if (para === ST.POSTADO) {
      await pedidos.avisarCliente(pedido, [
        `Seu pedido #${pedido.numero} foi postado e está a caminho pela ${envio.transportadora}.`,
        codigo ? `Acompanhe por aqui: ${linkRastreio(codigo)}` : 'Assim que o código de rastreio sair, a gente te manda.',
      ].join('\n\n'));
    } else if (para === ST.ENTREGUE) {
      await pedidos.entregar(pedido, { texto: `Seu pedido #${pedido.numero} foi entregue. Obrigado pela compra!` }).catch((e) => {
        if (e?.codigo !== 'TRANSICAO_INVALIDA') throw e;
      });
    } else if (para === ST.PROBLEMA) {
      await pedidos.avisarNegocio(pedido, { titulo: `Problema na entrega do pedido #${pedido.numero}`, mensagem: `A ${envio.transportadora} avisou um problema nesse envio. Abra o pedido pra ver o rastreio.` });
    }
  } catch (e) {
    console.error('[frete/webhook] aviso', envio.id, e?.message);
  }
  return { ok: true, aplicado: true };
}

module.exports = {
  ST, criarEnvioDoPedido, envioDoPedido, envioParaTela, comprarEtiqueta, pdfDaEtiqueta, cancelarEtiqueta, processarWebhook, linkRastreio,
  _internos: { statusDoEvento, podeAvancar, destinatarioDoPedido },
};
