const test = require('node:test');
const assert = require('node:assert');
const { ambienteDaChave, mascararChave, validarEntrada, contaDoAsaas, acharWebhook, corpoDoWebhook, EVENTOS } = require('./configAsaas');

const PROD = `$aact_prod_${'a'.repeat(60)}1234`;
const TESTE = `$aact_hmlg_${'b'.repeat(60)}9f3a`;

test('ambienteDaChave reconhece o prefixo', () => {
  assert.equal(ambienteDaChave(PROD), 'producao');
  assert.equal(ambienteDaChave(TESTE), 'sandbox');
  assert.equal(ambienteDaChave('chave-antiga-sem-prefixo'), null);
  assert.equal(ambienteDaChave(null), null);
});

test('mascararChave nunca devolve a chave inteira', () => {
  const m = mascararChave(PROD);
  assert.equal(m, '$aact_prod_••••••••1234');
  assert.ok(!m.includes('aaaa'));
  assert.equal(mascararChave(''), '');
  assert.equal(mascararChave('curta'), '••••');
});

test('validarEntrada exige chave completa e ambiente', () => {
  assert.deepEqual(validarEntrada({ apiKey: '', ambiente: 'producao' }).campos, ['apiKey']);
  assert.deepEqual(validarEntrada({ apiKey: 'curta', ambiente: 'producao' }).campos, ['apiKey']);
  assert.deepEqual(validarEntrada({ apiKey: `${PROD} x`, ambiente: 'producao' }).campos, ['apiKey']);
  assert.deepEqual(validarEntrada({ apiKey: PROD, ambiente: 'outro' }).campos, ['ambiente']);
  assert.deepEqual(validarEntrada({ apiKey: ` ${PROD} `, ambiente: 'producao' }), { ok: true, apiKey: PROD, ambiente: 'producao' });
});

test('validarEntrada barra chave de teste em producao e o contrario', () => {
  assert.match(validarEntrada({ apiKey: TESTE, ambiente: 'producao' }).erro, /ambiente de testes/);
  assert.match(validarEntrada({ apiKey: PROD, ambiente: 'sandbox' }).erro, /de produção/);
  assert.ok(validarEntrada({ apiKey: TESTE, ambiente: 'sandbox' }).ok);
});

test('contaDoAsaas pega nome e documento', () => {
  assert.deepEqual(contaDoAsaas({ companyName: 'Sellergy Cloud LTDA', name: 'Fulano', cpfCnpj: '12.345.678/0001-90', email: 'a@b.com' }),
    { nome: 'Sellergy Cloud LTDA', cpfCnpj: '12345678000190', email: 'a@b.com' });
  assert.equal(contaDoAsaas({ name: 'Fulano', cpfCnpj: '123.456.789-09' }).nome, 'Fulano');
  assert.equal(contaDoAsaas({}), null);
  assert.equal(contaDoAsaas(null), null);
});

test('acharWebhook compara o endereco sem query nem barra final', () => {
  const url = 'https://api.sellergycloud.com/webhooks/assinatura/asaas';
  const lista = [
    { id: 'w1', url: 'https://api.sellergycloud.com/webhooks/pagamento/asaas' },
    { id: 'w2', url: `${url}/` },
  ];
  assert.equal(acharWebhook(lista, url).id, 'w2');
  assert.equal(acharWebhook([{ id: 'w3', url: `${url}?conta=1` }], url).id, 'w3');
  assert.equal(acharWebhook([], url), null);
  assert.equal(acharWebhook(undefined, url), null);
});

test('corpoDoWebhook manda os eventos de cobranca e o token', () => {
  const c = corpoDoWebhook({ url: 'https://x/webhooks/assinatura/asaas', token: 't'.repeat(64), email: 'a@b.com' });
  assert.equal(c.authToken.length, 64);
  assert.equal(c.enabled, true);
  assert.equal(c.interrupted, false);
  assert.deepEqual(c.events, EVENTOS);
  assert.ok(c.events.includes('PAYMENT_RECEIVED') && c.events.includes('PAYMENT_OVERDUE'));
});
