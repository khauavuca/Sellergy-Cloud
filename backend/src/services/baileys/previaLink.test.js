const { test } = require('node:test');
const assert = require('node:assert/strict');
const { linkPublico } = require('./previaLink');

const BASE = 'https://sellergycloud.com';

test('acha o link do pedido no meio do texto', () => {
  const t = 'Pague por aqui: https://sellergycloud.com/pedido/gtESV26sCLz7rALcmwX4tGn0\n\nOu use o Pix';
  assert.deepEqual(linkPublico(t, BASE), { url: 'https://sellergycloud.com/pedido/gtESV26sCLz7rALcmwX4tGn0', tipo: 'pedido', chave: 'gtESV26sCLz7rALcmwX4tGn0' });
});

test('loja e agenda pelo slug, sem a pontuação do fim', () => {
  assert.equal(linkPublico('Veja: https://sellergycloud.com/loja/fashion.', BASE).chave, 'fashion');
  assert.equal(linkPublico('(https://sellergycloud.com/agendar/fashion)', BASE).tipo, 'agendar');
});

test('ignora link de outro site e caminho que não é público', () => {
  assert.equal(linkPublico('https://outrosite.com/pedido/abcdef', BASE), null);
  assert.equal(linkPublico('https://sellergycloud.com/app/vendas', BASE), null);
  assert.equal(linkPublico('sem link nenhum', BASE), null);
});
