const test = require('node:test');
const assert = require('node:assert/strict');
const { percentualEntrada, dividirEntrada } = require('./entradaAluguel');

const aluguel = (pct) => ({ temDevolucao: true, entradaPercentual: pct });
const comum = { temDevolucao: false, entradaPercentual: null };

test('percentual de entrada: so produto de aluguel, de 1 a 99', () => {
  assert.equal(percentualEntrada(aluguel(30)), 30);
  assert.equal(percentualEntrada(aluguel(0)), null);
  assert.equal(percentualEntrada(aluguel(100)), null);
  assert.equal(percentualEntrada(aluguel(null)), null);
  assert.equal(percentualEntrada({ temDevolucao: false, entradaPercentual: 30 }), null);
});

test('aluguel com entrada: paga o percentual agora e o resto depois', () => {
  const r = dividirEntrada([{ subtotal: 200, produto: aluguel(30) }]);
  assert.deepEqual(r, { total: 200, agora: 60, restante: 140, temEntrada: true });
});

test('produto comum e frete entram inteiros no que se paga agora', () => {
  const r = dividirEntrada([{ subtotal: 200, produto: aluguel(50) }, { subtotal: 80, produto: comum }], { frete: 20 });
  assert.deepEqual(r, { total: 300, agora: 200, restante: 100, temEntrada: true });
});

test('desconto e repartido na mesma proporcao entre agora e depois', () => {
  const r = dividirEntrada([{ subtotal: 200, produto: aluguel(50) }], { desconto: 20 });
  assert.deepEqual(r, { total: 180, agora: 90, restante: 90, temEntrada: true });
});

test('sem aluguel com entrada, ou restante menor que R$ 1: paga tudo agora', () => {
  assert.deepEqual(dividirEntrada([{ subtotal: 50, produto: comum }]), { total: 50, agora: 50, restante: 0, temEntrada: false });
  assert.deepEqual(dividirEntrada([{ subtotal: 1.5, produto: aluguel(50) }]), { total: 1.5, agora: 1.5, restante: 0, temEntrada: false });
});
