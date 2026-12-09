const test = require('node:test');
const assert = require('node:assert');
const { normalizarRegioes, linhaParaUf, textoPrazo, mesmoTexto, SUGESTAO } = require('./freteRegioes');
const { cotarEntrega, cotaPeloEndereco } = require('./frete');
const { recalcularPedido, normalizarItens } = require('./regras');

const base = () => ({
  ativo: true, cidade: 'São Paulo', uf: 'sp',
  linhas: { ...SUGESTAO, N: { valor: '55,00', prazoDe: 8, prazoAte: 14, ativo: false } },
  estados: { RJ: { valor: '19,90', prazoDe: 2, prazoAte: 3 } },
});

test('regioes: normaliza valor com virgula, UF e regiao desligada', () => {
  const { regioes, erro } = normalizarRegioes(base());
  assert.equal(erro, undefined);
  assert.equal(regioes.uf, 'SP');
  assert.equal(regioes.estados.RJ.valor, 19.9);
  assert.equal(regioes.linhas.N.ativo, false);
  assert.equal(regioes.linhas.N.valor, null);
});

test('regioes: ligado sem cidade, sem regiao ou com prazo invertido e recusado', () => {
  assert.ok(normalizarRegioes({ ...base(), cidade: '' }).erro);
  const nenhuma = Object.fromEntries(Object.keys(SUGESTAO).map((k) => [k, { ativo: false }]));
  assert.ok(normalizarRegioes({ ...base(), linhas: nenhuma, estados: {} }).erro);
  assert.ok(normalizarRegioes({ ...base(), linhas: { ...SUGESTAO, SE: { valor: 10, prazoDe: 6, prazoAte: 3 } } }).erro);
  assert.deepEqual(normalizarRegioes(null), { regioes: null });
});

test('regioes: escolhe estado ajustado, resto do estado e regiao', () => {
  const { regioes } = normalizarRegioes(base());
  assert.equal(linhaParaUf(regioes, 'RJ').valor, 19.9); // ajuste por estado
  assert.equal(linhaParaUf(regioes, 'SP').zona, 'ESTADO');
  assert.equal(linhaParaUf(regioes, 'MG').zona, 'SE');
  assert.equal(linhaParaUf(regioes, 'rs').zona, 'S');
  assert.equal(linhaParaUf(regioes, 'XX'), null);
});

test('regioes: texto do prazo e cidade sem acento', () => {
  assert.equal(textoPrazo(3, 6), '3 a 6 dias úteis');
  assert.equal(textoPrazo(1, 1), '1 dia útil');
  assert.equal(textoPrazo(null, null), null);
  assert.ok(mesmoTexto('sao paulo ', 'São  Paulo'));
  assert.ok(!mesmoTexto('', ''));
});

test('cotarEntrega: valor fixo na cidade, regiao fora e recusa onde nao entrega', async () => {
  const config = { freteModo: 'FIXO', freteEntrega: 15, freteRegioes: normalizarRegioes(base()).regioes };
  assert.ok(cotaPeloEndereco(config));
  assert.deepEqual(await cotarEntrega(config, { cidade: 'sao paulo', uf: 'SP' }), { valor: 15, km: null, zona: 'CIDADE' });
  const campinas = await cotarEntrega(config, { cidade: 'Campinas', uf: 'SP' });
  assert.equal(campinas.valor, 22);
  assert.equal(campinas.prazoDe, 2);
  assert.equal((await cotarEntrega(config, { cidade: 'Porto Alegre', uf: 'RS' })).zona, 'S');
  assert.equal((await cotarEntrega(config, { cidade: 'Manaus', uf: 'AM' })).codigo, 'FORA_DA_AREA');
});

test('cotarEntrega: sem fora da cidade, valor fixo vale pra qualquer endereco (como antes)', async () => {
  const config = { freteModo: 'FIXO', freteEntrega: 25, freteRegioes: null };
  assert.ok(!cotaPeloEndereco(config));
  assert.equal((await cotarEntrega(config, { cidade: 'Manaus', uf: 'AM' })).valor, 25);
});

test('pedido: frete gratis quando os produtos passam do valor', () => {
  const ID = '11111111-1111-1111-1111-111111111111';
  const variacoes = new Map([[ID, { id: ID, nome: 'P', preco: 100, estoqueAtual: 10, produto: { id: 'p', nome: 'Vestido', tipo: 'FISICO', visibilidade: 'ATIVO' } }]]);
  const regras = { entrega: 'ENTREGA', aceitaEntrega: true, aceitaRetirada: true, freteManual: 28, freteGratisAcima: 250 };
  const abaixo = recalcularPedido(normalizarItens([{ variacaoId: ID, quantidade: 2 }]), variacoes, regras);
  assert.equal(abaixo.frete, 28);
  const acima = recalcularPedido(normalizarItens([{ variacaoId: ID, quantidade: 3 }]), variacoes, regras);
  assert.equal(acima.frete, 0);
  assert.equal(acima.total, 300);
});
