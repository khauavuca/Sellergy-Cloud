const test = require('node:test');
const assert = require('node:assert');
const { montarPagamento, formasDaCobranca } = require('./pagamentoFatura');

const FATURA = { id: 'f1', competencia: '2026-12', valor: 119, vencimento: new Date('2026-12-20T15:00:00Z'), status: 'ABERTA', pagaEm: null, linkPagamento: 'https://asaas/i/1' };

test('formasDaCobranca: forma fixa ou todas quando o cliente escolhe', () => {
  assert.deepEqual(formasDaCobranca('PIX'), ['PIX']);
  assert.deepEqual(formasDaCobranca('BOLETO'), ['BOLETO']);
  assert.deepEqual(formasDaCobranca('CREDIT_CARD'), ['CREDIT_CARD']);
  assert.deepEqual(formasDaCobranca('UNDEFINED'), ['PIX', 'BOLETO', 'CREDIT_CARD']);
});

test('montarPagamento: Pix aberto traz QR e copia e cola', () => {
  const r = montarPagamento(FATURA, { billingType: 'PIX', invoiceUrl: 'https://asaas/i/2' }, { pix: { payload: '0002...', encodedImage: 'QUJD', expirationDate: '2026-12-21 23:59:59' } });
  assert.deepEqual(r.formas, ['PIX']);
  assert.equal(r.pix.copiaECola, '0002...');
  assert.equal(r.pix.qrCode, 'data:image/png;base64,QUJD');
  assert.equal(r.pixErro, null);
  assert.equal(r.boleto, null);
  assert.equal(r.boletoErro, null);
  assert.equal(r.link, 'https://asaas/i/2');
});

test('montarPagamento: boleto traz linha digitavel e PDF', () => {
  const r = montarPagamento(FATURA, { billingType: 'BOLETO', bankSlipUrl: 'https://asaas/b/1' }, { boleto: { identificationField: '0019...' } });
  assert.deepEqual(r.boleto, { linhaDigitavel: '0019...', pdf: 'https://asaas/b/1' });
  assert.equal(r.pix, null);
  assert.equal(r.pixErro, null);
});

test('montarPagamento: Pix indisponivel explica em vez de sumir', () => {
  const r = montarPagamento(FATURA, { billingType: 'UNDEFINED' }, { pixErro: 'O Pix ainda não está disponível.', boleto: { identificationField: '0019...' } });
  assert.equal(r.pix, null);
  assert.equal(r.pixErro, 'O Pix ainda não está disponível.');
  assert.ok(r.boleto);
});

test('montarPagamento: fatura paga nao devolve codigo nem link', () => {
  const r = montarPagamento({ ...FATURA, status: 'PAGA', pagaEm: new Date() }, { billingType: 'PIX', invoiceUrl: 'x' }, { pix: { payload: '0002' } });
  assert.equal(r.status, 'PAGA');
  assert.deepEqual(r.formas, []);
  assert.equal(r.pix, null);
  assert.equal(r.link, null);
  assert.equal(r.pixErro, null);
});

test('montarPagamento: fatura manual (sem cobranca) so tem a situacao', () => {
  const r = montarPagamento(FATURA, null);
  assert.equal(r.pix, null);
  assert.equal(r.boleto, null);
  assert.equal(r.link, 'https://asaas/i/1');
});
