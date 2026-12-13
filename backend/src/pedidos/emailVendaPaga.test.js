// E-mail de venda nova: conteudo, escape e quando manda ou nao.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const stub = (rel, exportsObj) => {
  const file = require.resolve(path.join(__dirname, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports: exportsObj };
};

const estado = { config: null, donos: [{ email: 'dono@loja.com' }], enviados: [], smtp: true };

stub('../prisma', {
  configuracaoCatalogo: { findUnique: async () => estado.config },
  cliente: { findUnique: async () => ({ nome: 'Loja Bella', brandNome: null, email: 'conta@loja.com' }) },
  usuario: { findMany: async () => estado.donos },
});
stub('../utils/email', {
  esc: require('../utils/email').esc,
  enviarEmail: async (m) => {
    if (!estado.smtp) return { ok: false, motivo: 'SEM_SMTP' };
    estado.enviados.push(m);
    return { ok: true };
  },
});

const { montarEmailVendaPaga, enviarEmailVendaPaga } = require('./emailVendaPaga');

const pedido = {
  id: 'p1', clienteId: 'c1', numero: 4, nomeCliente: 'Ana <script>', telefone: '62999990000',
  itens: [{ nome: 'Vestido', quantidade: 2, precoUnitario: 50 }, { nome: 'Cinto', quantidade: 1, precoUnitario: 12.5 }],
  frete: 0, total: 112.5, entrega: 'RETIRADA', pagoEm: new Date('2026-12-09T17:09:00Z'),
};

test('monta assunto, valor, itens e link', () => {
  const e = montarEmailVendaPaga({ pedido, nomeNegocio: 'Loja Bella', link: 'https://app/app/pedidos' });
  assert.match(e.assunto, /Venda nova: R\$\s?112,50 · pedido #4/);
  assert.match(e.html, /2× Vestido/);
  assert.match(e.html, /R\$\s?100,00/);
  assert.match(e.html, /https:\/\/app\/app\/pedidos/);
  assert.match(e.html, /Retirada no local/);
  assert.match(e.texto, /Cliente: Ana <script>/);
});

test('escapa o que o cliente digitou', () => {
  const e = montarEmailVendaPaga({ pedido, nomeNegocio: 'Loja', link: 'x' });
  assert.ok(!e.html.includes('<script>'));
  assert.ok(e.html.includes('Ana &lt;script&gt;'));
});

test('manda pro dono quando ligado (padrao)', async () => {
  estado.enviados = []; estado.config = null;
  const r = await enviarEmailVendaPaga(pedido);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(estado.enviados[0].para, ['dono@loja.com']);
});

test('nao manda quando o dono desligou', async () => {
  estado.enviados = []; estado.config = { emailVendaPaga: false };
  const r = await enviarEmailVendaPaga(pedido);
  assert.strictEqual(r.motivo, 'DESLIGADO');
  assert.strictEqual(estado.enviados.length, 0);
  estado.config = null;
});

test('sem usuario dono usa o e-mail da conta', async () => {
  estado.enviados = []; estado.donos = [];
  await enviarEmailVendaPaga(pedido);
  assert.deepStrictEqual(estado.enviados[0].para, ['conta@loja.com']);
  estado.donos = [{ email: 'dono@loja.com' }];
});

test('sem SMTP configurado nao quebra', async () => {
  estado.smtp = false;
  const r = await enviarEmailVendaPaga(pedido);
  assert.strictEqual(r.ok, false);
  estado.smtp = true;
});
