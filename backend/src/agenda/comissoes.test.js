const { test } = require('node:test');
const assert = require('node:assert');
test('resumirPessoa separa a comissao de atendimento do total', () => {
  const { resumirPessoa } = require('./comissoes');
  const r = resumirPessoa([
    { tipo: 'ATENDIMENTO', base: 100, valor: 40, status: 'A_PAGAR', descricao: 'Corte' },
    { tipo: 'PRODUTO', base: 50, valor: 5, status: 'A_PAGAR' },
    { tipo: 'VALE', valor: -20, status: 'A_PAGAR' },
  ]);
  assert.strictEqual(r.comissaoServicos, 40);
  assert.strictEqual(r.baseServicos, 100);
  assert.strictEqual(r.total, 25);
});
