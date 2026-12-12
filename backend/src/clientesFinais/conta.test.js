const test = require('node:test');
const assert = require('node:assert');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'teste';
const { lerNascimento, lerEmail, lerSessao } = require('./conta');

test('conta: data de nascimento valida', () => {
  const agora = new Date('2026-12-10T12:00:00Z');
  assert.equal(lerNascimento('1995-12-14', agora).valor.toISOString(), '1995-12-14T00:00:00.000Z');
  assert.equal(lerNascimento('', agora).valor, null);
  assert.equal(lerNascimento('1995-02-31', agora).ok, false);
  assert.equal(lerNascimento('2030-01-01', agora).ok, false);
  assert.equal(lerNascimento('14/12/1995', agora).ok, false);
});

test('conta: e-mail', () => {
  assert.equal(lerEmail(' Maria@Email.com ').valor, 'maria@email.com');
  assert.equal(lerEmail('').valor, null);
  assert.equal(lerEmail('maria@').ok, false);
});

test('conta: token do painel nao vale como sessao de cliente', () => {
  const jwt = require('jsonwebtoken');
  const doPainel = jwt.sign({ id: 'u1' }, process.env.JWT_SECRET);
  assert.equal(lerSessao({ headers: { authorization: `Cliente ${doPainel}` } }), null);
  assert.equal(lerSessao({ headers: {} }), null);
});

test('conta: endereco salvo precisa de CEP, rua, numero e cidade', () => {
  const { lerEndereco } = require('./conta');
  const ok = lerEndereco({ cep: '74000-000', rua: 'Rua A', numero: '10', cidade: 'Goiânia', uf: 'go' });
  assert.equal(ok.uf, 'GO');
  assert.ok(ok.id);
  assert.equal(lerEndereco({ cep: '74000', rua: 'Rua A', numero: '10', cidade: 'X' }), null);
  assert.equal(lerEndereco({ cep: '74000-000', rua: 'Rua A', cidade: 'X' }), null);
  assert.ok(lerEndereco({ cep: '74000-000', rua: 'Rua A', semNumero: true, quadra: '1', lote: '2', cidade: 'X' }));
});
