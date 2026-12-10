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

test('regioes: ligado sem cidade ou com prazo invertido e recusado; so a cidade (sem regiao) vale', () => {
  assert.ok(normalizarRegioes({ ...base(), cidade: '' }).erro);
  const soCidade = normalizarRegioes({ ativo: true, cidade: 'Goiânia', uf: 'go' });
  assert.equal(soCidade.erro, undefined);
  assert.deepEqual([soCidade.regioes.cidade, soCidade.regioes.uf, soCidade.regioes.linhas.SE.ativo], ['Goiânia', 'GO', false]);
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

test('cotarEntrega: valor fixo so na cidade da loja; a tabela antiga por regiao nao vale mais', async () => {
  // base() ainda traz linhas de regiao ligadas (lojas antigas): sao ignoradas.
  const config = { freteModo: 'FIXO', freteEntrega: 15, freteRegioes: normalizarRegioes(base()).regioes };
  assert.ok(cotaPeloEndereco(config));
  assert.deepEqual(await cotarEntrega(config, { cidade: 'sao paulo', uf: 'SP' }), { valor: 15, km: null, zona: 'CIDADE' });
  for (const fora of [{ cidade: 'Campinas', uf: 'SP' }, { cidade: 'Porto Alegre', uf: 'RS' }, { cidade: 'Manaus', uf: 'AM' }]) {
    const c = await cotarEntrega(config, fora);
    assert.equal(c.codigo, 'FORA_DA_AREA', fora.cidade);
    assert.equal(c.valor, undefined);
    assert.match(c.erro, /São Paulo\/SP/);
  }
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
