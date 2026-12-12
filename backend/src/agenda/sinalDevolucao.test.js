const test = require('node:test');
const assert = require('node:assert/strict');
const { devolveSinal, modoDevolucao } = require('./sinal');

const agora = new Date('2026-12-11T20:00:00Z');
const ag = (extra = {}) => ({ sinalStatus: 'PAGO', sinalCobrancaId: 'c1', status: 'CONFIRMED', data: new Date('2026-12-12T20:00:00Z'), ...extra });

test('sinal pago de horario futuro confirmado ou pendente volta ao cancelar', () => {
  assert.equal(devolveSinal(ag(), agora), true);
  assert.equal(devolveSinal(ag({ status: 'PENDING' }), agora), true);
});

test('sinal nao pago, sem cobranca ou ja devolvido nao devolve', () => {
  assert.equal(devolveSinal(ag({ sinalStatus: 'PENDENTE' }), agora), false);
  assert.equal(devolveSinal(ag({ sinalStatus: 'DEVOLVIDO' }), agora), false);
  assert.equal(devolveSinal(ag({ sinalCobrancaId: null }), agora), false);
  assert.equal(devolveSinal(null, agora), false);
});

test('atendimento concluido ou horario que ja passou nao devolve sozinho', () => {
  assert.equal(devolveSinal(ag({ status: 'COMPLETED' }), agora), false);
  assert.equal(devolveSinal(ag({ status: 'CANCELED' }), agora), false);
  assert.equal(devolveSinal(ag({ data: new Date('2026-12-11T19:00:00Z') }), agora), false);
});

test('modo de devolucao: automatica por padrao, manual quando o negocio escolhe', () => {
  assert.equal(modoDevolucao({ sinalDevolucao: 'MANUAL' }), 'MANUAL');
  assert.equal(modoDevolucao({ sinalDevolucao: 'AUTOMATICA' }), 'AUTOMATICA');
  assert.equal(modoDevolucao({ sinalDevolucao: 'qualquer' }), 'AUTOMATICA');
  assert.equal(modoDevolucao(null), 'AUTOMATICA');
});
