const { test } = require('node:test');
const assert = require('node:assert');
const { montarPayload, avisoFormatoMercadoPago } = require('./chaveDoCliente');

test('montarPayload usa o campo certo de cada provedor', () => {
  assert.deepStrictEqual(montarPayload('MERCADO_PAGO', '  APP_USR-123 '), { tipo: 'MERCADO_PAGO_KEY', payload: { accessToken: 'APP_USR-123' } });
  assert.strictEqual(montarPayload('ASAAS', '$aact_x').payload.apiKey, '$aact_x');
  assert.strictEqual(montarPayload('PAGARME', 'sk_x').payload.secretKey, 'sk_x');
  assert.strictEqual(montarPayload('MERCADO_PAGO', 'APP_USR-1', 'seg').payload.webhookSecret, 'seg');
});

test('montarPayload barra chave vazia, com espaco e provedor estranho', () => {
  assert.ok(montarPayload('MERCADO_PAGO', '   ').erro);
  assert.ok(montarPayload('MERCADO_PAGO', 'APP_USR-1 2').erro);
  assert.ok(montarPayload('PAYPAL', 'x').erro);
});

test('avisoFormatoMercadoPago aceita Access Token e recusa Public Key', () => {
  assert.strictEqual(avisoFormatoMercadoPago('APP_USR-123-abc'), null);
  assert.strictEqual(avisoFormatoMercadoPago('TEST-123'), null);
  assert.ok(avisoFormatoMercadoPago('APP_USR-pub'.replace('APP_USR-', '')));
  assert.ok(avisoFormatoMercadoPago('abc123clientsecret'));
});

test('mascararChave mostra so o comeco e o fim', () => {
  const { mascararChave } = require('./chaveDoCliente');
  const m = mascararChave('APP_USR-1234567890-abcdefghij-wxyz');
  assert.ok(m.startsWith('APP_USR-12'));
  assert.ok(m.endsWith('wxyz'));
  assert.ok(!m.includes('567890'));
  assert.strictEqual(mascararChave('curta12'), '••••••12');
  assert.strictEqual(mascararChave(''), null);
});
