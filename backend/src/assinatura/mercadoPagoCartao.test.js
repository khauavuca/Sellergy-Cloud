const test = require('node:test');
const assert = require('node:assert');
const cartao = require('./mercadoPagoCartao');

test('situacao do cartao segue o status da assinatura no Mercado Pago', () => {
  assert.equal(cartao.situacaoDoCartao('authorized'), 'ATIVO');
  assert.equal(cartao.situacaoDoCartao('pending'), 'PENDENTE');
  assert.equal(cartao.situacaoDoCartao('paused'), 'PAUSADO');
  assert.equal(cartao.situacaoDoCartao('cancelled'), null);
  assert.equal(cartao.situacaoDoCartao(null), null);
});

test('so cobranca aprovada, com pagamento e valor, da baixa', () => {
  const ap = (extra = {}) => ({ id: 1, transaction_amount: 149.9, payment: { id: 55, status: 'approved' }, ...extra });
  assert.equal(cartao.cobrancaAprovada(ap()), true);
  assert.equal(cartao.cobrancaAprovada(ap({ payment: { id: 55, status: 'rejected' } })), false);
  assert.equal(cartao.cobrancaAprovada(ap({ payment: { id: 55, status: 'refunded' } })), false);
  assert.equal(cartao.cobrancaAprovada(ap({ payment: { status: 'approved' } })), false);
  assert.equal(cartao.cobrancaAprovada(ap({ payment: null })), false);
  assert.equal(cartao.cobrancaAprovada(ap({ transaction_amount: 0 })), false);
  assert.equal(cartao.cobrancaAprovada(null), false);
});

test('o valor quita a fatura em aberto mais antiga que cabe nele', () => {
  const abertas = [
    { id: 'b', valor: 149.9, vencimento: new Date('2027-02-10') },
    { id: 'a', valor: 149.9, vencimento: new Date('2027-01-10') },
    { id: 'cara', valor: 500, vencimento: new Date('2026-12-10') },
  ];
  assert.equal(cartao.faturaParaOValor(abertas, 149.9).id, 'a');
  assert.equal(cartao.faturaParaOValor(abertas, '149.90').id, 'a');
  assert.equal(cartao.faturaParaOValor(abertas, 500).id, 'cara');
  assert.equal(cartao.faturaParaOValor(abertas, 149.89), null);
  assert.equal(cartao.faturaParaOValor([], 149.9), null);
});

test('assinatura no Mercado Pago: ja autorizada, so com o token do cartao', () => {
  const agora = new Date('2026-12-12T12:00:00Z');
  const base = { clienteId: 'c1', valor: 149.9, descricao: 'Sellergy Cloud - plano Pro (mensal)', email: 'dono@loja.com', token: 'e3ed6f098462036dd2cbabe314b9de2a', voltaPara: 'https://app/app/plano', agora };
  const mensal = cartao.corpoDaAssinatura({ ...base, ciclo: 'MENSAL', inicio: agora });
  assert.equal(mensal.status, 'authorized');
  assert.equal(mensal.card_token_id, base.token);
  assert.equal(mensal.external_reference, 'assinatura-c1');
  assert.deepEqual(mensal.auto_recurring, { frequency: 1, frequency_type: 'months', transaction_amount: 149.9, currency_id: 'BRL' });
  // Nada alem do token: nenhum campo de numero, validade ou codigo.
  assert.deepEqual(Object.keys(mensal).sort(), ['auto_recurring', 'back_url', 'card_token_id', 'external_reference', 'payer_email', 'reason', 'status']);
  // Assinou no teste: so comeca a cobrar no fim dele.
  const noTeste = cartao.corpoDaAssinatura({ ...base, ciclo: 'ANUAL', valor: 1439.04, inicio: new Date('2026-12-20T12:00:00Z') });
  assert.equal(noTeste.auto_recurring.frequency, 12);
  assert.equal(noTeste.auto_recurring.start_date, '2026-12-20T12:00:00.000Z');
  assert.equal(cartao.corpoDaAssinatura({ ...base, ciclo: 'MENSAL', descricao: 'x'.repeat(90) }).reason.length, 60);
});

test('public key: so o formato publico passa; o access token nunca', () => {
  const mp = require('./mercadoPagoPlanos');
  const publica = 'APP_USR-0a1b2c3d-1234-5678-9abc-def012345678';
  const secreta = 'APP_USR-1234567890123456-010101-abcdefabcdefabcdef-123456';
  assert.equal(mp.validarChavePublica(publica).chave, publica);
  assert.ok(mp.validarChavePublica(secreta).erro);
  assert.ok(mp.validarChavePublica(publica, publica).erro);
  assert.ok(mp.validarChavePublica('').erro);
  assert.equal(mp.chavePublica(), null);
  assert.equal(mp.situacao().cartao, false);
});

test('o cartao so quita fatura sem cobranca de outro lugar', () => {
  assert.equal(cartao.faturaDoMercadoPago({ cobrancaExternaId: null }), true);
  assert.equal(cartao.faturaDoMercadoPago({ cobrancaExternaId: 'mp:123' }), true);
  assert.equal(cartao.faturaDoMercadoPago({ cobrancaExternaId: 'pay_asaas_1' }), false);
});

test('aviso publico: mesmo id espera 30s e ha teto por minuto', () => {
  const t0 = 10_000_000;
  assert.equal(cartao.podeConsultar('subscription_preapproval:abc123', t0), 'ok');
  assert.equal(cartao.podeConsultar('subscription_preapproval:abc123', t0 + 5000), 'repetido');
  assert.equal(cartao.podeConsultar('subscription_preapproval:abc123', t0 + 31000), 'ok');
  let cheio = 0;
  for (let i = 0; i < 80; i += 1) if (cartao.podeConsultar(`x:${i}`, t0 + 32000) === 'cheio') cheio += 1;
  assert.equal(cheio, 22);
  // Janela nova: volta a aceitar.
  assert.equal(cartao.podeConsultar('x:novo', t0 + 95000), 'ok');
});
