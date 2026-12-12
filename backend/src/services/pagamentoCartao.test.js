const test = require('node:test');
const assert = require('node:assert');
const { chavePublicaValida, lerPedidoCartao, motivoRecusa } = require('./pagamentoCartao');

test('cartao: chave publica por provedor', () => {
  assert.equal(chavePublicaValida('MERCADO_PAGO', 'APP_USR-1a2b3c4d-5e6f'), true);
  assert.equal(chavePublicaValida('MERCADO_PAGO', 'pk_abc'), false);
  assert.equal(chavePublicaValida('PAGARME', 'pk_test_abc123'), true);
  assert.equal(chavePublicaValida('PAGARME', 'sk_test_abc123'), false, 'chave secreta nunca vai pro navegador');
  assert.equal(chavePublicaValida('ASAAS', 'qualquer'), false);
});

test('cartao: so aceita token e escolhas, nunca o cartao', () => {
  const ok = lerPedidoCartao({ token: 'abc123def456', parcelas: 3, metodoCartao: 'visa', email: 'A@B.com', cpf: '123.456.789-09', numero: '4111111111111111' });
  assert.equal(ok.token, 'abc123def456');
  assert.equal(ok.parcelas, 3);
  assert.equal(ok.email, 'a@b.com');
  assert.equal(ok.cpf, '12345678909');
  assert.equal(ok.numero, undefined);
  assert.ok(lerPedidoCartao({ token: 'x' }).erro);
  assert.ok(lerPedidoCartao({ token: 'abc123def456', parcelas: 13 }).erro);
  assert.ok(lerPedidoCartao({ token: 'abc123def456', metodoCartao: 'visa<script>' }).erro);
});

test('cartao: motivo da recusa em portugues', () => {
  assert.match(motivoRecusa('cc_rejected_insufficient_amount'), /limite/);
  assert.match(motivoRecusa('cc_rejected_bad_filled_security_code'), /dado do cartão/);
  assert.match(motivoRecusa('qualquer'), /recusado/);
});

test('cartao: segundo clique simultaneo e barrado', async () => {
  const m = require('./pagamentoCartao');
  const corpo = { token: 'abc123def456' };
  const a = m.cobrarCartao({ clienteId: 'x', origem: 'PEDIDO', refId: 'r1', valor: 10, corpo }).catch((e) => e);
  const b = await m.cobrarCartao({ clienteId: 'x', origem: 'PEDIDO', refId: 'r1', valor: 10, corpo }).catch((e) => e);
  assert.equal(b.codigo, 'EM_ANDAMENTO');
  await a;
});
