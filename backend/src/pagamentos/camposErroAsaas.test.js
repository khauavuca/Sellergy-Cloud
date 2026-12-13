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

test('chave Pix em CPF so vale se for o CPF do responsavel', () => {
  const { validarChavePix } = require('./subcontaAsaas');
  const cpf = '52998224725';
  assert.strictEqual(validarChavePix('CPF', cpf, { cpfResponsavel: '529.982.247-25' }), null);
  assert.ok(validarChavePix('CPF', '11144477735', { cpfResponsavel: cpf }));
  assert.ok(validarChavePix('CPF', '12345678900', { cpfResponsavel: cpf }));
});
