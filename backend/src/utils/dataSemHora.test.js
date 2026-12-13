const test = require('node:test');
const assert = require('node:assert');
const { hojeNoBrasil, dataDeCalendario, vencimentoDoProvedor, pagamentoDoProvedor } = require('./dataSemHora');

const diaBr = (d) => new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);

test('data de calendario continua no mesmo dia no Brasil', () => {
  assert.equal(diaBr(dataDeCalendario('2026-12-15')), '2026-12-15');
  assert.equal(diaBr(dataDeCalendario('2026-12-01')), '2026-12-01');
  assert.equal(dataDeCalendario('2026-12-15T18:30:00Z').toISOString(), '2026-12-15T18:30:00.000Z');
  assert.equal(dataDeCalendario(''), null);
  assert.equal(dataDeCalendario('abc'), null);
});

test('vencimento sem hora vale ate o fim do dia no Brasil', () => {
  const v = vencimentoDoProvedor('2026-12-11');
  assert.equal(diaBr(v), '2026-12-11');
  assert.ok(v.getTime() > new Date('2026-12-11T22:00:00-03:00').getTime());
});

test('pagamento de hoje sem hora e agora; de outro dia fica naquele dia', () => {
  const agora = new Date('2026-12-01T13:20:00Z'); // 10:20 no Brasil
  assert.equal(pagamentoDoProvedor('2026-12-01', agora).getTime(), agora.getTime());
  assert.equal(diaBr(pagamentoDoProvedor('2026-11-28', agora)), '2026-11-28');
  assert.equal(pagamentoDoProvedor(undefined, agora).getTime(), agora.getTime());
  assert.equal(pagamentoDoProvedor('2026-12-01T13:00:00Z', agora).toISOString(), '2026-12-01T13:00:00.000Z');
});

test('hoje no Brasil nao vira o dia as 21h', () => {
  assert.equal(hojeNoBrasil(new Date('2026-12-12T01:30:00Z')), '2026-12-11');
  assert.equal(hojeNoBrasil(new Date('2026-12-12T03:00:00Z')), '2026-12-12');
});
