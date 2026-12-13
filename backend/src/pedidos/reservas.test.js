// Reserva de estoque do pedido em aberto: disputa pela ultima unidade,
// cancelamento, vencimento em 24 h e pagamento (sem baixar duas vezes).
// Sem banco: um prisma falso guarda pedidos e saldo em memoria, e a trava do
// negocio (pg_advisory_xact_lock) vira uma fila de verdade, segurada ate a
// transacao terminar, como no Postgres.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const stub = (rel, exportsObj) => {
  const file = require.resolve(path.join(__dirname, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports: exportsObj };
};

const CLI = 'cli-1';
const OUTRO = 'cli-2';
const V1 = '11111111-1111-4111-8111-111111111111';
const V2 = '22222222-2222-4222-8222-222222222222';

const estado = { variacoes: [], pedidos: [], cobrancasCriadas: 0, seq: 0, usarTrava: true };
const pausa = () => new Promise((ok) => { setImmediate(ok); });

function casa(p, where = {}) {
  if (where.clienteId && p.clienteId !== where.clienteId) return false;
  if (typeof where.id === 'string' && p.id !== where.id) return false;
  if (where.id?.not && p.id === where.id.not) return false;
  if (typeof where.status === 'string' && p.status !== where.status) return false;
  if (where.status?.in && !where.status.in.includes(p.status)) return false;
  if (where.criadoEm?.lt && !(p.criadoEm < where.criadoEm.lt)) return false;
  return true;
}

const pedidoFake = {
  findMany: async ({ where }) => { await pausa(); return estado.pedidos.filter((p) => casa(p, where)).map((p) => ({ ...p })); },
  findFirst: async ({ where, orderBy }) => {
    await pausa();
    const lista = estado.pedidos.filter((p) => casa(p, where));
    if (orderBy?.numero === 'desc') lista.sort((a, b) => b.numero - a.numero);
    return lista[0] ? { ...lista[0] } : null;
  },
  findUnique: async ({ where }) => { const p = estado.pedidos.find((x) => x.id === where.id); return p ? { ...p } : null; },
  create: async ({ data }) => {
    await pausa();
    estado.seq += 1;
    const p = { id: `ped-${estado.seq}`, criadoEm: new Date(), vendaId: null, cobrancaId: null, ...data };
    estado.pedidos.push(p);
    return { ...p };
  },
  update: async ({ where, data }) => { const p = estado.pedidos.find((x) => x.id === where.id); Object.assign(p, data); return { ...p }; },
  updateMany: async ({ where, data }) => {
    const lista = estado.pedidos.filter((p) => casa(p, where));
    lista.forEach((p) => Object.assign(p, data));
    return { count: lista.length };
  },
};

const variacaoFake = {
  findMany: async ({ where }) => {
    await pausa();
    return estado.variacoes
      .filter((v) => where.id.in.includes(v.id) && v.produto.clienteId === where.produto.clienteId)
      .map((v) => ({ ...v, produto: { ...v.produto } }));
  },
  findFirst: async () => null,
};

// Trava por chave: quem chega depois espera a transacao de quem chegou antes.
const filas = new Map();
async function adquirir(tx, chave) {
  if (!estado.usarTrava) return;
  const anterior = filas.get(chave) || Promise.resolve();
  let soltar;
  filas.set(chave, new Promise((ok) => { soltar = ok; }));
  tx.aoTerminar.push(soltar);
  await anterior;
}

const prismaFake = {
  pedido: pedidoFake,
  variacaoProduto: variacaoFake,
  cliente: { findUnique: async () => ({ nome: 'Loja Bella', brandNome: null, caixaAutomatico: true }) },
  lead: { findFirst: async () => null },
  cobranca: { findFirst: async () => null },
  sessaoCaixa: { findFirst: async () => ({ id: 'sessao-1' }) },
  lancamentoFinanceiro: { create: async () => ({}) },
  $transaction: async (fn) => {
    const tx = { pedido: pedidoFake, variacaoProduto: variacaoFake, sessaoCaixa: prismaFake.sessaoCaixa, cliente: prismaFake.cliente, lancamentoFinanceiro: prismaFake.lancamentoFinanceiro, aoTerminar: [] };
    try { return await fn(tx); } finally { tx.aoTerminar.forEach((s) => s()); }
  },
};

stub('../prisma', prismaFake);
stub('../clientesFinais/porTelefone', { acharOuCriarLead: async () => ({ lead: { id: 'lead-1' } }) });
stub('./frete', { cotarEntrega: async () => ({ valor: 0 }), cotaPeloEndereco: () => false });
stub('../frete/cotacao', { cotarTransportadoras: async () => ({ opcoes: [] }) });
stub('../frete/envioService', { criarEnvioDoPedido: async () => null });
stub('../frete/envioConfig', { lerIdOpcao: () => null });
stub('../services/campanhaPresente', { normalizarCodigoPresente: () => '' });
stub('../utils/locks', { lockClienteAdvisory: adquirir });
stub('../services/caixaAutomatico', { obterOuAbrirSessaoCaixa: async () => ({ sessao: { id: 'sessao-1' } }) });
// A venda e quem baixa o saldo de verdade (uma vez, na transacao do pagamento).
stub('../services/vendaService', {
  criarVenda: async ({ itensValidados }) => {
    for (const it of itensValidados) estado.variacoes.find((v) => v.id === it.variacao.id).estoqueAtual -= it.quantidade;
    return { venda: { id: `venda-${estado.seq += 1}`, numero: 1, valor: 0 } };
  },
});
stub('../services/pagamentoService', {
  criarCobranca: async (dados) => {
    estado.cobrancasCriadas += 1;
    await new Promise((ok) => { setTimeout(ok, 20); });
    return { id: `cob-${estado.cobrancasCriadas}`, status: 'PENDENTE', metodo: 'PIX', qrCode: '000201PIX', linkUrl: null, ...dados };
  },
});
stub('../services/cobrancasAbertas', { cancelarCobrancasAbertas: async () => {} });
stub('../storage/minio', { chaveDeUrl: () => null });
stub('../services/mensagemTenant', { enviarMensagemTenant: async () => ({ ok: true }) });
stub('../utils/notificacoes', { criarNotificacaoTenant: async () => {} });

const { somarReservas, disponivel, reservasDoNegocio } = require('./reservas');
const { recalcularPedido } = require('./regras');
const servico = require('./pedidoService');

function zerar({ estoque = 1 } = {}) {
  estado.pedidos = []; estado.cobrancasCriadas = 0; estado.usarTrava = true;
  estado.variacoes = [
    { id: V1, nome: 'P', preco: 100, precoCusto: 40, estoqueAtual: estoque, produto: { id: 'prod-1', clienteId: CLI, nome: 'Blusa', tipo: 'FISICO', visibilidade: 'ATIVO' } },
    { id: V2, nome: 'M', preco: 50, precoCusto: 20, estoqueAtual: 5, produto: { id: 'prod-2', clienteId: CLI, nome: 'Saia', tipo: 'FISICO', visibilidade: 'ATIVO' } },
  ];
}

const pedir = (quantidade = 1, variacaoId = V1) => servico.criarPedido({
  clienteId: CLI,
  origem: 'CATALOGO',
  entrada: { itens: [{ variacaoId, quantidade }], entrega: 'RETIRADA', nome: 'Julia Prado', telefone: '11987654321' },
  config: { aceitaRetirada: true },
});

const livre = async (variacaoId = V1) => {
  const reservas = await reservasDoNegocio(prismaFake, CLI);
  return disponivel(estado.variacoes.find((v) => v.id === variacaoId).estoqueAtual, reservas.get(variacaoId));
};

// --------------------------- regras puras ---------------------------

test('somarReservas: soma por variacao e ignora item torto', () => {
  const mapa = somarReservas([
    { itens: [{ variacaoId: V1, quantidade: 2 }, { variacaoId: V2, quantidade: 1 }] },
    { itens: [{ variacaoId: V1, quantidade: 3 }, { variacaoId: '', quantidade: 9 }, { variacaoId: V2, quantidade: -1 }] },
    { itens: null },
    null,
  ]);
  assert.equal(mapa.get(V1), 5);
  assert.equal(mapa.get(V2), 1);
  assert.equal(mapa.size, 2);
});

test('disponivel: saldo menos reserva, nunca negativo', () => {
  assert.equal(disponivel(5, 2), 3);
  assert.equal(disponivel(5, undefined), 5);
  assert.equal(disponivel(1, 3), 0);
  assert.equal(disponivel(null, 1), 0);
});

test('recalcularPedido: o reservado nao esta a venda e a mensagem diz quanto sobra', () => {
  const variacoes = new Map([[V1, { id: V1, nome: 'P', preco: 100, estoqueAtual: 3, estoqueReservado: 2, produto: { id: 'p', nome: 'Blusa', tipo: 'FISICO', visibilidade: 'ATIVO' } }]]);
  const regras = { entrega: 'RETIRADA', aceitaRetirada: true, aceitaEntrega: false };
  assert.equal(recalcularPedido([{ variacaoId: V1, quantidade: 1 }], variacoes, regras).total, 100);
  assert.throws(() => recalcularPedido([{ variacaoId: V1, quantidade: 2 }], variacoes, regras), (e) => {
    assert.equal(e.codigo, 'SEM_ESTOQUE');
    assert.equal(e.status, 409);
    assert.equal(e.semEstoque[0].disponivel, 1);
    assert.match(e.message, /Só temos 1 de/);
    return true;
  });
});

// --------------------------- fluxo do pedido ---------------------------

test('o pedido criado reserva a peca: saldo fica igual, disponivel cai', async () => {
  zerar({ estoque: 3 });
  await pedir(2);
  assert.equal(estado.variacoes[0].estoqueAtual, 3, 'nada e baixado ao criar');
  assert.equal(await livre(), 1);
  await assert.rejects(pedir(2), (e) => e.codigo === 'SEM_ESTOQUE' && e.semEstoque[0].disponivel === 1);
  await pedir(1);
  assert.equal(await livre(), 0);
});

test('disputa pela ultima unidade: dois pedidos ao mesmo tempo, so um passa', async () => {
  zerar({ estoque: 1 });
  const r = await Promise.allSettled([pedir(1), pedir(1), pedir(1)]);
  const criados = r.filter((x) => x.status === 'fulfilled');
  const recusados = r.filter((x) => x.status === 'rejected');
  assert.equal(criados.length, 1);
  assert.equal(recusados.length, 2);
  for (const x of recusados) assert.equal(x.reason.codigo, 'SEM_ESTOQUE');
  assert.equal(estado.pedidos.length, 1);
  assert.equal(await livre(), 0);
});

test('controle: sem a trava do negocio a mesma disputa venderia a peca duas vezes', async () => {
  // Prova que o teste acima depende da trava (e nao passa por acaso).
  zerar({ estoque: 1 });
  estado.usarTrava = false;
  const r = await Promise.allSettled([pedir(1), pedir(1)]);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 2);
});

test('reserva de um negocio nao pesa no outro', async () => {
  zerar({ estoque: 1 });
  await pedir(1);
  assert.equal((await reservasDoNegocio(prismaFake, CLI)).get(V1), 1);
  assert.equal((await reservasDoNegocio(prismaFake, OUTRO)).size, 0);
});

test('cancelar devolve a peca pra venda', async () => {
  zerar({ estoque: 1 });
  const pedido = await pedir(1);
  await assert.rejects(pedir(1), (e) => e.codigo === 'SEM_ESTOQUE');
  await servico.cancelar(pedido, { motivo: 'cliente desistiu' });
  assert.equal(estado.variacoes[0].estoqueAtual, 1);
  assert.equal(await livre(), 1);
  const novo = await pedir(1);
  assert.equal(novo.status, 'NOVO');
});

test('vencer em 24 h sem pagamento devolve a peca', async () => {
  zerar({ estoque: 1 });
  const velho = await pedir(1);
  estado.pedidos.find((p) => p.id === velho.id).criadoEm = new Date(Date.now() - 25 * 3600 * 1000);
  assert.equal(await livre(), 0);
  const r = await servico.expirarPedidosVencidos();
  assert.equal(r.expirados, 1);
  assert.equal(estado.pedidos[0].status, 'CANCELADO');
  assert.equal(await livre(), 1);
  await pedir(1);
});

test('pedido dentro das 24 h continua reservando', async () => {
  zerar({ estoque: 1 });
  const recente = await pedir(1);
  estado.pedidos.find((p) => p.id === recente.id).criadoEm = new Date(Date.now() - 23 * 3600 * 1000);
  assert.equal((await servico.expirarPedidosVencidos()).expirados, 0);
  assert.equal(await livre(), 0);
});

test('pagar baixa o saldo UMA vez e solta a reserva (nao desconta em dobro)', async () => {
  zerar({ estoque: 3 });
  const pedido = await pedir(2);
  assert.equal(await livre(), 1);
  const r = await servico.registrarPagamento(pedido.id, CLI, { automatico: true });
  assert.equal(r.pedido.status, 'PAGO');
  assert.equal(r.estoqueInsuficiente, false);
  assert.equal(estado.variacoes[0].estoqueAtual, 1, 'saldo: 3 - 2');
  assert.equal((await reservasDoNegocio(prismaFake, CLI)).get(V1), undefined, 'pago nao reserva mais');
  assert.equal(await livre(), 1, 'se descontasse em dobro sobraria -1');
  // O provedor avisando de novo nao baixa outra vez.
  const de_novo = await servico.registrarPagamento(pedido.id, CLI, { automatico: true });
  assert.equal(de_novo.jaPago, true);
  assert.equal(estado.variacoes[0].estoqueAtual, 1);
});

test('aguardando pagamento continua reservando; a ultima peca fica com quem pediu primeiro', async () => {
  zerar({ estoque: 1 });
  const pedido = await pedir(1);
  estado.pedidos[0].status = 'AGUARDANDO_PAGAMENTO';
  await assert.rejects(pedir(1), (e) => e.codigo === 'SEM_ESTOQUE');
  await servico.registrarPagamento(pedido.id, CLI, { automatico: true });
  assert.equal(estado.variacoes[0].estoqueAtual, 0);
  await assert.rejects(pedir(1), (e) => e.codigo === 'SEM_ESTOQUE');
});

// --------------------------- cobranca do pedido ---------------------------

test('dois toques em "gerar o Pix" ao mesmo tempo criam UMA cobranca', async () => {
  zerar({ estoque: 2 });
  const pedido = await pedir(1);
  estado.pedidos[0].status = 'AGUARDANDO_PAGAMENTO';
  const aberto = { ...pedido, status: 'AGUARDANDO_PAGAMENTO' };
  const [a, b] = await Promise.all([servico.gerarPixDoPedido(aberto), servico.gerarPixDoPedido(aberto)]);
  assert.equal(estado.cobrancasCriadas, 1);
  assert.equal(a.id, b.id);
});

test('aceitar clicado duas vezes: uma cobranca e uma mensagem', async () => {
  zerar({ estoque: 2 });
  const pedido = await pedir(1);
  const [a, b] = await Promise.all([servico.aceitarECobrar(pedido), servico.aceitarECobrar(pedido)]);
  assert.equal(estado.cobrancasCriadas, 1);
  assert.equal(a.cobranca.id, b.cobranca.id);
  assert.equal(estado.pedidos[0].status, 'AGUARDANDO_PAGAMENTO');
});
