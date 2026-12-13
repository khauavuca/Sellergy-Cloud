const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const file = require.resolve(path.join(__dirname, '../prisma'));
require.cache[file] = { id: file, filename: file, loaded: true, exports: {} };
const { paraVitrine, situacaoDaCompra, prazoDaCompra, PRAZO_COMPRA_MS } = require('./pacotesPublico');
const { podeUsarPacote, situacaoPacote } = require('./pacotes');

const modelo = { id: 'm1', nome: 'Massagem · 4', servico: 'Massagem', produtoId: 'p1', sessoes: 4, preco: 504, validadeDias: 90, intervaloMinDias: 7 };

test('vitrine: valor por sessao, economia e desconto contra o avulso', () => {
  const v = paraVitrine(modelo, 140);
  assert.equal(v.valorSessao, 126);
  assert.equal(v.economia, 56);
  assert.equal(v.descontoPct, 10);
  assert.equal(v.precoAvulso, 140);
});

test('vitrine: sem preco avulso ou pacote mais caro nao inventa economia', () => {
  assert.equal(paraVitrine(modelo, NaN).economia, 0);
  assert.equal(paraVitrine(modelo, NaN).precoAvulso, null);
  assert.equal(paraVitrine(modelo, 100).economia, 0);
  assert.equal(paraVitrine(modelo, 100).descontoPct, 0);
});

test('compra pelo link: pendente por 24 h, depois expira; paga vira PAGO', () => {
  const agora = new Date('2026-12-10T12:00:00Z');
  const criada = (h) => new Date(agora.getTime() - h * 3600 * 1000);
  assert.equal(situacaoDaCompra({ status: 'AGUARDANDO', criadoEm: criada(1) }, agora), 'PENDENTE');
  assert.equal(situacaoDaCompra({ status: 'AGUARDANDO', criadoEm: criada(25) }, agora), 'EXPIRADO');
  assert.equal(situacaoDaCompra({ status: 'ATIVO', criadoEm: criada(30) }, agora), 'PAGO');
  assert.equal(situacaoDaCompra({ status: 'CANCELADO', criadoEm: criada(1) }, agora), 'CANCELADO');
  assert.equal(situacaoDaCompra(null, agora), 'INEXISTENTE');
  // Vencida fica guardada como EXPIRADO (nao e apagada) e continua sem uso.
  assert.equal(situacaoDaCompra({ status: 'EXPIRADO', criadoEm: criada(30) }, agora), 'EXPIRADO');
  assert.equal(situacaoPacote({ status: 'EXPIRADO', sessoesTotal: 4, sessoesUsadas: 0, validoAte: agora }), 'AGUARDANDO');
  assert.equal(podeUsarPacote({ pacote: { status: 'EXPIRADO', sessoesTotal: 4, sessoesUsadas: 0, validoAte: new Date(agora.getTime() + 864e5) }, dataAgendamento: agora }).ok, false);
  assert.equal(PRAZO_COMPRA_MS, 24 * 3600 * 1000);
});

test('pacote ainda nao pago nao pode ser usado no agendamento', () => {
  const pacote = { status: 'AGUARDANDO', sessoesTotal: 4, sessoesUsadas: 0, validoAte: new Date(Date.now() + 30 * 864e5) };
  assert.equal(situacaoPacote(pacote), 'AGUARDANDO');
  const r = podeUsarPacote({ pacote, dataAgendamento: new Date(Date.now() + 864e5) });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /ainda não foi pago/);
  assert.equal(podeUsarPacote({ pacote: { ...pacote, status: 'ATIVO' }, dataAgendamento: new Date(Date.now() + 864e5) }).ok, true);
});

test('compra com horario reservado: 24 h pra pagar, nunca depois do horario', () => {
  const criadoEm = new Date('2026-12-10T12:00:00Z');
  const h = (n) => new Date(criadoEm.getTime() + n * 3600 * 1000);
  assert.equal(prazoDaCompra({ criadoEm }).getTime(), h(24).getTime());
  assert.equal(prazoDaCompra({ criadoEm }, h(48)).getTime(), h(24).getTime());
  assert.equal(prazoDaCompra({ criadoEm }, h(2)).getTime(), h(2).getTime());
  const pacote = { status: 'AGUARDANDO', criadoEm };
  assert.equal(situacaoDaCompra(pacote, h(5)), 'PENDENTE');
  assert.equal(situacaoDaCompra(pacote, h(5), h(48)), 'PENDENTE');
  assert.equal(situacaoDaCompra(pacote, h(25), h(48)), 'EXPIRADO');
  assert.equal(situacaoDaCompra(pacote, h(3), h(2)), 'EXPIRADO');
});

test('onde paga o pacote: online por padrao, so aceita os tres modos', () => {
  const { modoPagamento } = require('./pacotesPublico');
  assert.equal(modoPagamento({}), 'ONLINE');
  assert.equal(modoPagamento(null), 'ONLINE');
  assert.equal(modoPagamento({ pacotePagamento: 'LOJA' }), 'LOJA');
  assert.equal(modoPagamento({ pacotePagamento: 'AMBOS' }), 'AMBOS');
  assert.equal(modoPagamento({ pacotePagamento: 'qualquer' }), 'ONLINE');
});

test('cancelar pelo site: so pago online, sem sessao usada e ate 24 h do pagamento', () => {
  const { motivoNaoCancela } = require('./pacotesPublico');
  const agora = new Date('2026-12-11T12:00:00Z');
  const ha = (h) => new Date(agora.getTime() - h * 3600 * 1000);
  const ativo = { status: 'ATIVO', sessoesUsadas: 0 };
  assert.equal(motivoNaoCancela(ativo, { pagoEm: ha(2) }, agora), null);
  assert.equal(motivoNaoCancela(ativo, { pagoEm: ha(23.9) }, agora), null);
  assert.match(motivoNaoCancela(ativo, { pagoEm: ha(25) }, agora), /24 horas/);
  assert.match(motivoNaoCancela(ativo, null, agora), /pago na loja/);
  assert.match(motivoNaoCancela({ ...ativo, sessoesUsadas: 1 }, { pagoEm: ha(2) }, agora), /já usou/);
  assert.match(motivoNaoCancela({ ...ativo, status: 'CANCELADO' }, { pagoEm: ha(2) }, agora), /não está ativo/);
});

test('provedores: cancelar cobranca aberta existe nos tres e no padrao nao quebra', async () => {
  const { criarProvedor } = require('../adapters/pagamento');
  const { ProvedorPagamento } = require('../adapters/pagamento/ProvedorPagamento');
  assert.deepEqual(await ProvedorPagamento.prototype.cancelarCobranca('x'), { cancelada: false });
  for (const nome of ['MERCADO_PAGO', 'ASAAS', 'PAGARME']) {
    const psp = criarProvedor(nome, { credencial: null, modo: 'fixture' });
    assert.deepEqual(await psp.cancelarCobranca('abc', { metodo: 'PIX' }), { cancelada: true }, nome);
    assert.deepEqual(await psp.cancelarCobranca('abc', { metodo: 'LINK' }), { cancelada: true }, nome);
  }
});
