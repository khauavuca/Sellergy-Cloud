const test = require('node:test');
const assert = require('node:assert');
const { homologacaoLiberada, podeEmitirNoAmbiente, trocaProibida } = require('./homologacao');

const banco = (valor) => ({ cliente: { findUnique: async () => valor } });

test('homologacao so para o negocio marcado', async () => {
  assert.equal(await homologacaoLiberada('a', banco({ homologacaoFiscal: true })), true);
  assert.equal(await homologacaoLiberada('a', banco({ homologacaoFiscal: false })), false);
  assert.equal(await homologacaoLiberada('a', banco(null)), false);
  assert.equal(await homologacaoLiberada(null, banco({ homologacaoFiscal: true })), false);
});

test('emite em producao sempre; em homologacao so com a permissao', () => {
  assert.equal(podeEmitirNoAmbiente({ ambiente: 'PRODUCAO' }, false), true);
  assert.equal(podeEmitirNoAmbiente({ ambiente: 'HOMOLOGACAO' }, false), false);
  assert.equal(podeEmitirNoAmbiente({ ambiente: 'HOMOLOGACAO' }, true), true);
});

test('loja comum nao volta de producao para homologacao', () => {
  assert.equal(trocaProibida({ ambiente: 'HOMOLOGACAO' }, { ambiente: 'PRODUCAO' }, false), true);
  assert.equal(trocaProibida({ ambiente: 'homologacao' }, { ambiente: 'PRODUCAO' }, false), true);
  assert.equal(trocaProibida({ ambiente: 'HOMOLOGACAO' }, { ambiente: 'PRODUCAO' }, true), false);
  assert.equal(trocaProibida({ ambiente: 'HOMOLOGACAO' }, { ambiente: 'HOMOLOGACAO' }, false), false);
  assert.equal(trocaProibida({ ambiente: 'PRODUCAO' }, { ambiente: 'PRODUCAO' }, false), false);
  assert.equal(trocaProibida({}, { ambiente: 'PRODUCAO' }, false), false);
});
