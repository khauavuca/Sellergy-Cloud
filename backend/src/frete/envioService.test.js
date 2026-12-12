// Webhook de rastreio: o envio so anda pra frente e o aviso repetido nao muda nada.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const stub = (rel, exportsObj) => {
  const file = require.resolve(path.join(__dirname, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports: exportsObj };
};

const ID = '0000aaaa-aa00-00aa-aa00-000000aaaaaa';
const estado = { envio: null, pedido: null, mensagens: [], entregues: 0, avisos: [] };
stub('../prisma', {
  envio: {
    findFirst: async ({ where }) => (estado.envio && where.idExterno === estado.envio.idExterno ? { ...estado.envio } : null),
    updateMany: async ({ where, data }) => {
      if (!estado.envio || where.status !== estado.envio.status) return { count: 0 };
      Object.assign(estado.envio, data);
      return { count: 1 };
    },
  },
  pedido: { findFirst: async () => estado.pedido },
});
stub('../pedidos/pedidoService', {
  avisarCliente: async (_p, texto) => { estado.mensagens.push(texto); },
  avisarNegocio: async (_p, n) => { estado.avisos.push(n); },
  entregar: async () => { estado.entregues += 1; },
});
stub('./cotacao', { cotarTransportadoras: async () => ({ opcoes: [] }) });
stub('./integracao', { ErroFrete: class extends Error {}, PROVEDOR: 'MELHOR_ENVIO', tokenDoTenant: async () => 't', marcarReconectar: async () => {} });

const { processarWebhook, _internos } = require('./envioService');
const { podeAvancar, statusDoEvento } = _internos;

const novo = (status) => {
  estado.envio = { id: 'e1', clienteId: 'c1', pedidoId: 'p1', idExterno: ID, status, transportadora: 'Correios', rastreio: null, eventos: [] };
  estado.pedido = { id: 'p1', clienteId: 'c1', numero: 42, telefone: '11999999999' };
  estado.mensagens = []; estado.entregues = 0; estado.avisos = [];
};
const evento = (event, extra = {}) => ({ event, data: { id: ID, ...extra } });

test('postado: guarda o rastreio e avisa o cliente uma vez so', async () => {
  novo('ETIQUETA_PRONTA');
  await processarWebhook(evento('order.posted', { tracking: 'ME23002OWZ7BR' }));
  assert.equal(estado.envio.status, 'POSTADO');
  assert.equal(estado.envio.rastreio, 'ME23002OWZ7BR');
  assert.equal(estado.mensagens.length, 1);
  assert.match(estado.mensagens[0], /ME23002OWZ7BR/);
  await processarWebhook(evento('order.posted', { tracking: 'ME23002OWZ7BR' }));
  assert.equal(estado.mensagens.length, 1, 'repetido nao avisa de novo');
});

test('entregue fecha o pedido; aviso atrasado nao volta o envio', async () => {
  novo('POSTADO');
  await processarWebhook(evento('order.delivered'));
  assert.equal(estado.envio.status, 'ENTREGUE');
  assert.equal(estado.entregues, 1);
  await processarWebhook(evento('order.posted'));
  await processarWebhook(evento('order.cancelled'));
  assert.equal(estado.envio.status, 'ENTREGUE');
  assert.equal(estado.entregues, 1);
});

test('problema na entrega avisa o lojista', async () => {
  novo('POSTADO');
  await processarWebhook(evento('order.undelivered'));
  assert.equal(estado.envio.status, 'PROBLEMA');
  assert.equal(estado.avisos.length, 1);
});

test('evento de envio desconhecido ou malformado e ignorado', async () => {
  novo('ETIQUETA_PRONTA');
  for (const corpo of [null, {}, { event: 'order.posted' }, { event: 'x', data: { id: ID } }, { event: 'order.posted', data: { id: 'nao-e-uuid' } },
    { event: 'order.posted', data: { id: '1111aaaa-aa00-00aa-aa00-000000aaaaaa' } }]) {
    const r = await processarWebhook(corpo);
    assert.ok(r.ignorado, JSON.stringify(corpo));
  }
  assert.equal(estado.envio.status, 'ETIQUETA_PRONTA');
});

test('rastreio com caractere estranho nao e gravado', async () => {
  novo('ETIQUETA_PRONTA');
  await processarWebhook(evento('order.posted', { tracking: '<script>alert(1)</script>' }));
  assert.equal(estado.envio.rastreio, null);
});

test('ordem dos status', () => {
  assert.equal(statusDoEvento('order.created'), null);
  assert.equal(podeAvancar('A_ETIQUETAR', 'ETIQUETA_PRONTA'), true);
  assert.equal(podeAvancar('EM_TRANSITO', 'POSTADO'), false);
  assert.equal(podeAvancar('PROBLEMA', 'ENTREGUE'), true);
  assert.equal(podeAvancar('A_ETIQUETAR', 'PROBLEMA'), false);
  assert.equal(podeAvancar('POSTADO', 'CANCELADO'), false);
  assert.equal(podeAvancar('CANCELADO', 'POSTADO'), false);
});
