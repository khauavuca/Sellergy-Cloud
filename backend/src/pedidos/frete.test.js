const test = require('node:test');
const assert = require('node:assert');
const { normalizarFaixas, valorPorFaixa } = require('./frete');

test('frete: ordena faixas e aceita virgula', () => {
  const { faixas } = normalizarFaixas([{ ateKm: '20', valor: '15' }, { ateKm: '10', valor: '8,5' }]);
  assert.deepEqual(faixas, [{ ateKm: 10, valor: 8.5 }, { ateKm: 20, valor: 15 }]);
});

test('frete: recusa vazio, repetido e km invalido', () => {
  assert.ok(normalizarFaixas([]).erro);
  assert.ok(normalizarFaixas([{ ateKm: 10, valor: 1 }, { ateKm: 10, valor: 2 }]).erro);
  assert.ok(normalizarFaixas([{ ateKm: 0, valor: 1 }]).erro);
});

test('frete: valor da faixa e fora da area', () => {
  const faixas = [{ ateKm: 10, valor: 8 }, { ateKm: 20, valor: 15 }];
  assert.equal(valorPorFaixa(4.5, faixas), 8);
  assert.equal(valorPorFaixa(10, faixas), 8);
  assert.equal(valorPorFaixa(10.1, faixas), 15);
  assert.equal(valorPorFaixa(25, faixas), null);
});
