const test = require('node:test');
const assert = require('node:assert');
const mp = require('./mercadoPagoPlanos');

const fatura = { id: '11111111-2222-3333-4444-555555555555', valor: 149.9, status: 'ABERTA', cobrancaExternaId: null };
const pg = (extra = {}) => ({ id: 987, status: 'approved', transaction_amount: 149.9, external_reference: mp.referenciaDa(fatura.id), payment_method_id: 'pix', ...extra });

test('pagamento so quita com a referencia da fatura, aprovado e no valor cheio', () => {
  assert.equal(mp.pagamentoQuita(pg(), fatura), true);
  assert.equal(mp.pagamentoQuita(pg({ status: 'pending' }), fatura), false);
  assert.equal(mp.pagamentoQuita(pg({ status: 'refunded' }), fatura), false);
  assert.equal(mp.pagamentoQuita(pg({ transaction_amount: 1 }), fatura), false);
  assert.equal(mp.pagamentoQuita(pg({ transaction_amount: 149.89 }), fatura), false);
  assert.equal(mp.pagamentoQuita(pg({ external_reference: 'plano-outra-fatura' }), fatura), false);
  assert.equal(mp.pagamentoQuita(pg({ external_reference: null }), fatura), false);
  assert.equal(mp.pagamentoQuita(null, fatura), false);
});

test('pix pendente e reaproveitado so enquanto vale e bate com a fatura', () => {
  const agora = new Date('2026-12-12T12:00:00Z');
  const vivo = pg({ status: 'pending', date_of_expiration: '2026-12-13T11:00:00Z', point_of_interaction: { transaction_data: { qr_code: '000201', qr_code_base64: 'AAAA' } } });
  assert.equal(mp.pixReaproveitavel(vivo, fatura, agora), true);
  assert.equal(mp.pixReaproveitavel({ ...vivo, date_of_expiration: '2026-12-12T12:05:00Z' }, fatura, agora), false);
  assert.equal(mp.pixReaproveitavel({ ...vivo, status: 'cancelled' }, fatura, agora), false);
  assert.equal(mp.pixReaproveitavel({ ...vivo, transaction_amount: 99 }, fatura, agora), false);
  assert.equal(mp.pixReaproveitavel({ ...vivo, external_reference: 'plano-x' }, fatura, agora), false);
  assert.deepEqual(mp.pixDoPagamento(vivo), { copiaECola: '000201', qrCode: 'data:image/png;base64,AAAA', expiraEm: '2026-12-13T11:00:00Z' });
  assert.equal(mp.pixDoPagamento({ id: 1 }), null);
});

test('chave: formato do Mercado Pago e chave de teste', () => {
  assert.equal(mp.validarChave('').erro.includes('Cole'), true);
  assert.ok(mp.validarChave('sk_live_abc').erro);
  assert.equal(mp.validarChave(' APP_USR-1234567890123456-010101-abcdefabcdefabcdef-123456 ').ok, true);
  assert.equal(mp.chaveDeTeste('TEST-1234'), true);
  assert.equal(mp.chaveDeTeste('APP_USR-1234'), false);
});

test('sem chave salva, nada e cobrado pelo Mercado Pago', () => {
  assert.equal(mp.ligado(), false);
  assert.equal(mp.cuidaDa(fatura), false);
  assert.equal(mp.cuidaDa({ ...fatura, cobrancaExternaId: 'mp:123' }), false);
  assert.equal(mp.daFatura({ cobrancaExternaId: 'mp:123' }), true);
  assert.equal(mp.daFatura({ cobrancaExternaId: 'pay_abc' }), false);
  const { urlAviso, cartao: temCartao, chavePublicaFinal, ...situacao } = mp.situacao();
  assert.equal(temCartao, false);
  assert.equal(chavePublicaFinal, null);
  assert.deepEqual(situacao, { configurado: false, ligado: false, teste: null, conta: null, salvoEm: null });
  assert.ok(urlAviso === null || urlAviso.endsWith('/webhooks/assinatura/mercado-pago'));
  // Fatura paga no cartao recorrente tambem e do Mercado Pago (nunca vai pro Asaas).
  assert.equal(mp.daFatura({ cobrancaExternaId: 'mp:cartao:987' }), true);
});
