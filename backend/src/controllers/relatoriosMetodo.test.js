const { test } = require('node:test');
const assert = require('node:assert');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'x';
const { metodoCanonico, filtroDeMetodo } = require('./RelatoriosController');

test('metodoCanonico junta cartao da agenda com cartao da venda', () => {
  assert.strictEqual(metodoCanonico('CARTAO_CREDITO'), 'CREDITO');
  assert.strictEqual(metodoCanonico('CARTAO_DEBITO'), 'DEBITO');
  assert.strictEqual(metodoCanonico('PIX'), 'PIX');
  assert.strictEqual(metodoCanonico(null), null);
});

test('filtroDeMetodo busca os dois nomes do cartao', () => {
  assert.deepStrictEqual(filtroDeMetodo('CREDITO'), { in: ['CREDITO', 'CARTAO_CREDITO'] });
  assert.deepStrictEqual(filtroDeMetodo('CARTAO_DEBITO'), { in: ['DEBITO', 'CARTAO_DEBITO'] });
  assert.strictEqual(filtroDeMetodo('PIX'), 'PIX');
});
