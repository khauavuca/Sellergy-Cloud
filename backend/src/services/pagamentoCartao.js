// Cartao na tela de pagamento (pedido da loja e sinal da agenda).
//
// Seguranca:
//   - Mercado Pago e Pagar.me: o cartao e digitado em campos que mandam os
//     dados DIRETO do navegador pro banco (Brick do MP / POST /tokens do
//     Pagar.me com a chave publica). Pro nosso servidor chega so um token
//     descartavel; nunca numero, validade ou CVV. Nada disso vai pra log.
//   - Asaas: nao gera token no navegador, entao o cartao e pago na fatura do
//     proprio Asaas (link so de cartao). Nunca passamos cartao pelo servidor.
//   - O valor vem SEMPRE do registro (pedido/sinal), nunca do navegador.
//   - Uma cobranca de cartao aprovada por vez: se ja tem uma PAGO pro mesmo
//     pedido/sinal, recusa (evita cobrar duas vezes num clique duplo).
//   - Aprovado na hora: baixa pelo mesmo caminho do webhook
//     (aplicarStatusCobranca, condicional e idempotente).

const prisma = require('../prisma');
const { carregarCredencialDecifrada } = require('../credenciais');
const { provedorDoTenant, criarCobranca } = require('./pagamentoService');
const { aplicarStatusCobranca } = require('./cobrancaPagamento');

const EMBUTIDO = ['MERCADO_PAGO', 'PAGARME'];

function erro(mensagem, status = 422, codigo) {
  return Object.assign(new Error(mensagem), { status, codigo });
}

/** Chave publica tem a cara certa pro provedor? PURA. */
function chavePublicaValida(provedor, chave) {
  const c = String(chave || '').trim();
  if (!c || /\s/.test(c) || c.length > 200) return false;
  if (provedor === 'MERCADO_PAGO') return /^(APP_USR|TEST)-[A-Za-z0-9-]+$/.test(c);
  if (provedor === 'PAGARME') return /^pk_[A-Za-z0-9_]+$/.test(c);
  return false;
}

/**
 * Como o cliente paga com cartao nessa loja:
 *   { modo:'embutido', provedor, chavePublica } -> campos na nossa pagina
 *   { modo:'link', provedor }                    -> pagina do banco
 *   null                                         -> sem pagamento ativo
 */
async function opcoesCartao(clienteId) {
  const config = await prisma.configuracaoPagamento.findUnique({ where: { clienteId }, select: { provedor: true, ativo: true, credencialId: true } });
  if (!config?.ativo || !config.credencialId) return null;
  const { modoPagamento } = require('./pagamentoService');
  const real = modoPagamento() === 'live' || process.env.NODE_ENV !== 'production';
  if (!real) return null;
  if (EMBUTIDO.includes(config.provedor)) {
    const cred = await carregarCredencialDecifrada({ credencialId: config.credencialId, clienteId }).catch(() => null);
    const chavePublica = cred?.dados?.publicKey;
    if (chavePublicaValida(config.provedor, chavePublica)) return { modo: 'embutido', provedor: config.provedor, chavePublica };
  }
  return { modo: 'link', provedor: config.provedor };
}

/** Le e confere o que o navegador mandou (so token e escolhas, nunca o cartao). PURA. */
function lerPedidoCartao(corpo = {}) {
  const token = String(corpo.token || '').trim();
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(token)) return { erro: 'Cartão inválido. Confira os dados e tente de novo.' };
  const parcelas = Number(corpo.parcelas || 1);
  if (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > 12) return { erro: 'Número de parcelas inválido.' };
  const metodoCartao = corpo.metodoCartao ? String(corpo.metodoCartao).slice(0, 40) : undefined;
  if (metodoCartao && !/^[a-z_]+$/.test(metodoCartao)) return { erro: 'Bandeira inválida.' };
  const emissorId = corpo.emissorId ? String(corpo.emissorId).replace(/\D/g, '').slice(0, 20) || undefined : undefined;
  const email = String(corpo.email || '').trim().toLowerCase().slice(0, 120);
  const cpf = String(corpo.cpf || '').replace(/\D/g, '');
  if (cpf && cpf.length !== 11 && cpf.length !== 14) return { erro: 'CPF inválido.' };
  const dispositivoId = corpo.dispositivoId ? String(corpo.dispositivoId).slice(0, 200) : undefined;
  return { token, parcelas, metodoCartao, emissorId, email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : undefined, cpf: cpf || undefined, dispositivoId };
}

/** Motivo de recusa em portugues (o resto: mensagem generica). PURA. */
function motivoRecusa(motivo) {
  const m = String(motivo || '');
  if (/insufficient|saldo|limit/i.test(m)) return 'Cartão sem limite suficiente. Tente outro cartão ou pague com Pix.';
  if (/bad_filled|invalid|security_code|expir/i.test(m)) return 'Algum dado do cartão está errado. Confira número, validade e código.';
  if (/call_for_authorize/i.test(m)) return 'O banco do cartão pediu autorização. Libere no app do banco e tente de novo.';
  if (/high_risk|blacklist|fraud/i.test(m)) return 'O pagamento foi recusado por segurança. Tente outro cartão ou pague com Pix.';
  return 'O cartão foi recusado. Tente outro cartão ou pague com Pix.';
}

/**
 * Cobra o cartao (token) e, aprovado, da baixa na hora.
 * @returns {Promise<{status:'PAGO'|'RECUSADO'|'PENDENTE', mensagem?:string}>}
 */
// Trava por pedido/sinal: dois cliques (ou duas abas) ao mesmo tempo nao
// viram duas cobrancas. Um processo de backend so, entao memoria basta.
const emAndamento = new Set();

async function cobrarCartao(args) {
  const chave = `${args.origem}:${args.refId}`;
  if (emAndamento.has(chave)) throw erro('Já estamos processando um pagamento deste pedido. Aguarde alguns segundos.', 409, 'EM_ANDAMENTO');
  emAndamento.add(chave);
  try {
    return await cobrarCartaoSemTrava(args);
  } finally {
    emAndamento.delete(chave);
  }
}

async function cobrarCartaoSemTrava({ clienteId, origem, refId, valor, descricao, corpo, pagadorBase = {} }) {
  const lido = lerPedidoCartao(corpo);
  if (lido.erro) throw erro(lido.erro);
  if (!(Number(valor) > 0)) throw erro('Nada a pagar.', 409);

  const { config, psp } = await provedorDoTenant(clienteId);
  if (!EMBUTIDO.includes(config.provedor) || typeof psp.cobrarCartao !== 'function') {
    throw erro('Essa loja recebe cartão pela página do banco.', 409, 'CARTAO_SO_LINK');
  }
  // Modo de teste (fixture) "aprova" qualquer token sem cobrar: nunca em producao.
  if (psp.modo !== 'live' && process.env.NODE_ENV === 'production') {
    throw erro('Cartão indisponível agora. Pague com Pix.', 409, 'CARTAO_INDISPONIVEL');
  }
  const jaPago = await prisma.cobranca.findFirst({ where: { clienteId, origem, refId, status: 'PAGO' }, select: { id: true } });
  if (jaPago) throw erro('Esse pagamento já foi feito.', 409, 'JA_PAGO');

  const cobranca = await prisma.cobranca.create({
    data: { clienteId, origem, refId, valor, metodo: 'CARTAO', status: 'PENDENTE', provedor: config.provedor },
  });
  let dto;
  try {
    dto = await psp.cobrarCartao({
      valor, descricao, refExterna: cobranca.id, token: lido.token, parcelas: lido.parcelas,
      metodoCartao: lido.metodoCartao, emissorId: lido.emissorId, dispositivoId: lido.dispositivoId,
      pagador: { nome: pagadorBase.nome, email: lido.email || pagadorBase.email, cpf: lido.cpf || pagadorBase.cpf },
    });
  } catch (e) {
    await prisma.cobranca.update({ where: { id: cobranca.id }, data: { status: 'CANCELADO' } });
    console.error(`[cartao] ${config.provedor} falhou na cobranca ${cobranca.id}: ${e?.message}`);
    throw erro('Não deu pra falar com o banco agora. Tente de novo em instantes.', 502, 'PSP_ERRO');
  }
  await prisma.cobranca.update({ where: { id: cobranca.id }, data: { provedorCobrancaId: dto.provedorCobrancaId } });

  if (dto.status === 'PAGO') {
    await aplicarStatusCobranca({ ...cobranca, provedorCobrancaId: dto.provedorCobrancaId }, 'PAGO', dto.pagoEm);
    return { status: 'PAGO' };
  }
  if (dto.status === 'CANCELADO') {
    await prisma.cobranca.update({ where: { id: cobranca.id }, data: { status: 'CANCELADO' } });
    return { status: 'RECUSADO', mensagem: motivoRecusa(dto.motivo) };
  }
  // Em analise: o webhook assinado do banco termina o servico.
  return { status: 'PENDENTE', mensagem: 'Pagamento em análise. Esta tela atualiza sozinha.' };
}

/** Link da pagina do banco so pra cartao (Asaas, ou loja sem chave publica). */
async function linkCartao(args) {
  // Dois cliques ao mesmo tempo: uma fatura so (o segundo recebe a do primeiro).
  // A chave leva o negocio, e sem refId nao ha o que juntar: duas lojas nunca
  // dividem a mesma execucao (nem o link uma da outra).
  if (!args.clienteId || !args.refId) return linkCartaoSemTrava(args);
  return require('../utils/chaveRepeticao').umaPorVez(`link-cartao:${args.clienteId}:${args.origem}:${args.refId}`, () => linkCartaoSemTrava(args));
}

async function linkCartaoSemTrava({ clienteId, origem, refId, valor, descricao, pagador, leadId }) {
  if (!(Number(valor) > 0)) throw erro('Nada a pagar.', 409);
  const jaPago = await prisma.cobranca.findFirst({ where: { clienteId, origem, refId, status: 'PAGO' }, select: { id: true } });
  if (jaPago) throw erro('Esse pagamento já foi feito.', 409, 'JA_PAGO');
  // Reaproveita o link de cartao ainda aberto (nao cria uma fatura por clique).
  const aberto = await prisma.cobranca.findFirst({
    where: { clienteId, origem, refId, metodo: 'LINK', status: 'PENDENTE', linkUrl: { not: null } },
    orderBy: { criadoEm: 'desc' }, select: { linkUrl: true, valor: true },
  });
  if (aberto && Number(aberto.valor) === Number(valor)) return { url: aberto.linkUrl };
  const cob = await criarCobranca({ clienteId, origem, refId, valor, metodo: 'LINK', descricao, pagador, leadId, soCartao: true });
  if (!cob.linkUrl) throw erro('Não deu pra abrir a página do cartão agora.', 502);
  return { url: cob.linkUrl };
}

module.exports = { opcoesCartao, cobrarCartao, linkCartao, chavePublicaValida, lerPedidoCartao, motivoRecusa };
