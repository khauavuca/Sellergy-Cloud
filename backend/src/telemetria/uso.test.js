const test = require('node:test');
const assert = require('node:assert/strict');
const { limparLote, normalizarRota, limparRotulo, limparMensagem, limparChamada } = require('./uso');

test('rota perde ids, numeros e a query', () => {
  assert.equal(normalizarRota('/app/vendas/8f3a1c2e-1111-2222-3333-444455556666/editar?x=1'), '/app/vendas/:id/editar');
  assert.equal(normalizarRota('/app/crm/123/'), '/app/crm/:id');
  assert.equal(normalizarRota('javascript:alert(1)'), '');
});

test('rotulo com dado pessoal ou valor e descartado', () => {
  assert.equal(limparRotulo('  Salvar\n venda '), 'Salvar venda');
  assert.equal(limparRotulo('maria@loja.com'), '');
  assert.equal(limparRotulo('(11) 99999-0000'), '');
  assert.equal(limparRotulo('R$ 120,00'), '');
  assert.equal(limparRotulo('x'), '');
});

test('mensagem de erro sai sem e-mail, id nem endereco', () => {
  const m = limparMensagem('Falha em https://api.x.com/a?b=1 para ana@x.com id 8f3a1c2e-1111-2222-3333-444455556666 pedido 123456');
  assert.ok(!/@|https|8f3a|123456/.test(m), m);
});

test('chamada de API e normalizada; lixo e descartado', () => {
  assert.equal(limparChamada('POST /vendas/991 422'), 'POST /vendas/:id 422');
  assert.equal(limparChamada('GET /crm/leads 0'), 'GET /crm/leads sem resposta');
  assert.equal(limparChamada('DROP TABLE'), '');
});

test('lote soma repetidos, limita quantidade e ignora o que nao serve', () => {
  const r = limparLote([
    { t: 'TELA', a: '/app/vendas', n: 2, s: 30 },
    { t: 'TELA', a: '/app/vendas', n: 1, s: 15 },
    { t: 'CLIQUE', a: '/app/vendas', b: 'Nova venda', n: 99999 },
    { t: 'CLIQUE', a: '/app/vendas', b: 'ana@x.com' },
    { t: 'FLUXO', a: '/app/vendas', b: '/app/vendas' },
    { t: 'FLUXO', a: '/app/vendas', b: '/app/crm/55' },
    { t: 'OUTRO', a: '/app' },
    { t: 'ERRO_API', a: '/app/vendas', b: 'POST /vendas 500' },
    null, 'x',
  ]);
  const de = (t) => r.filter((i) => i.tipo === t);
  assert.deepEqual(de('TELA'), [{ tipo: 'TELA', chave: '/app/vendas', chave2: '', quantidade: 3, segundos: 45 }]);
  assert.equal(de('CLIQUE').length, 1);
  assert.equal(de('CLIQUE')[0].quantidade, 500);
  assert.deepEqual(de('FLUXO').map((i) => i.chave2), ['/app/crm/:id']);
  assert.equal(de('ERRO_API')[0].chave2, 'POST /vendas 500');
  assert.equal(r.length, 4);
  assert.deepEqual(limparLote('nada'), []);
});
