const test = require('node:test');
const assert = require('node:assert');
const { deveVencer, FOLGA_VENCIMENTO_MS } = require('./cobrancasAbertas');

const agora = new Date('2026-12-11T15:00:00Z');
const ha = (ms) => new Date(agora.getTime() - ms);

test('cobranca pendente vence depois do vencimento mais a folga', () => {
  assert.equal(deveVencer({ status: 'PENDENTE', origem: 'PEDIDO', vencimento: ha(FOLGA_VENCIMENTO_MS + 1000) }, agora), true);
  assert.equal(deveVencer({ status: 'PENDENTE', origem: 'PACOTE', vencimento: ha(FOLGA_VENCIMENTO_MS + 1000) }, agora), true);
});

test('dentro da folga, sem vencimento ou ja resolvida nao vence', () => {
  assert.equal(deveVencer({ status: 'PENDENTE', origem: 'PEDIDO', vencimento: ha(60 * 1000) }, agora), false);
  assert.equal(deveVencer({ status: 'PENDENTE', origem: 'PEDIDO', vencimento: null }, agora), false);
  assert.equal(deveVencer({ status: 'PAGO', origem: 'PEDIDO', vencimento: ha(FOLGA_VENCIMENTO_MS * 4) }, agora), false);
  assert.equal(deveVencer(null, agora), false);
});

test('sinal do agendamento fica com a rotina propria', () => {
  assert.equal(deveVencer({ status: 'PENDENTE', origem: 'AGENDAMENTO', vencimento: ha(FOLGA_VENCIMENTO_MS * 4) }, agora), false);
});
