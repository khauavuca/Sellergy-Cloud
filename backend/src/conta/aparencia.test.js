const test = require('node:test');
const assert = require('node:assert');
const { normalizarAparencia, aparenciaPublica } = require('./aparencia');

test('aparencia: padrao quando vazio', () => {
  const a = aparenciaPublica('loja', null);
  assert.equal(a.layout, 'grade3');
  assert.equal(a.tema, 'claro');
  assert.deepEqual(a.destaques, []);
  assert.equal(aparenciaPublica('agenda', null).layout, undefined);
});

test('aparencia: limpa instagram, cor e opcoes invalidas', () => {
  const r = normalizarAparencia('loja', { instagram: 'https://instagram.com/fashion.loja/', corPrincipal: '#AA00BB', layout: 'xpto', fonte: 'elegante' });
  assert.equal(r.dados.instagram, 'fashion.loja');
  assert.equal(r.dados.corPrincipal, '#aa00bb');
  assert.equal(r.dados.layout, 'grade3');
  assert.equal(r.dados.fonte, 'elegante');
});

test('aparencia: recusa cor e capa invalidas', () => {
  const r = normalizarAparencia('agenda', { corFundo: 'vermelho', capa: 'javascript:alert(1)' });
  assert.deepEqual(r.campos.sort(), ['capa', 'corFundo']);
});
