const test = require('node:test');
const assert = require('node:assert');
const { camposDoErroAsaas } = require('./subcontaAsaas');

test('erro do Asaas vira o campo certo do assistente', () => {
  const r = camposDoErroAsaas([{ code: 'invalid_email', description: 'O email fulano@x.com já está em uso.' }]);
  assert.deepStrictEqual(r.campos, ['negocio.email']);
  assert.strictEqual(r.mensagens['negocio.email'], 'O email fulano@x.com já está em uso.');
  assert.deepStrictEqual(camposDoErroAsaas([{ description: 'O CPF informado é inválido.' }]).campos, ['responsavel.cpf']);
  assert.deepStrictEqual(camposDoErroAsaas([{ code: 'invalid_cpfCnpj', description: 'CNPJ já cadastrado.' }]).campos, ['negocio.cnpj']);
  assert.deepStrictEqual(camposDoErroAsaas([{ code: 'invalid_postalCode', description: 'CEP inválido.' }]).campos, ['negocio.cep']);
  assert.deepStrictEqual(camposDoErroAsaas([{ description: 'Erro qualquer do servidor.' }]).campos, []);
});
