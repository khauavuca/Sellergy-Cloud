const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const file = require.resolve(path.join(__dirname, '../prisma'));
require.cache[file] = { id: file, filename: file, loaded: true, exports: {} };
const { dadosDoAceite } = require('./aceite');
const { VERSAO_TERMOS, aceitouTermos } = require('./versao');

test('aceite: so vale o aceite explicito', () => {
  assert.equal(aceitouTermos({ aceiteTermos: true }), true);
  assert.equal(aceitouTermos({ aceiteTermos: 'true' }), false);
  assert.equal(aceitouTermos({}), false);
  assert.equal(aceitouTermos(undefined), false);
});

test('aceite: a prova guarda versao, contexto, ip e navegador cortados', () => {
  const d = dadosDoAceite({ clienteId: 'c1', usuarioId: 'u1', contexto: 'ASSINATURA', detalhe: { plano: 'PRO' }, ip: '1.2.3.4', userAgent: 'x'.repeat(900) });
  assert.equal(d.versaoTermos, VERSAO_TERMOS);
  assert.equal(d.contexto, 'ASSINATURA');
  assert.deepEqual(d.detalhe, { plano: 'PRO' });
  assert.equal(d.ip, '1.2.3.4');
  assert.equal(d.userAgent.length, 300);
  assert.equal(dadosDoAceite({ clienteId: 'c1', contexto: 'ASSINATURA' }).usuarioId, null);
});
