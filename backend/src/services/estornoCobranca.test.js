const test = require('node:test');
const assert = require('node:assert');
const { situacaoDoEstorno } = require('./estornoCobranca');

const paga = (extra = {}) => ({ id: 'c1', status: 'PAGO', provedor: 'MERCADO_PAGO', provedorCobrancaId: '123', origem: 'AVULSA', valor: 50, ...extra });
const com = (extra) => situacaoDoEstorno({ cobranca: paga(), provedorAtual: 'MERCADO_PAGO', ...extra });

test('so cobranca paga, com registro no provedor atual, pode ser estornada', () => {
  assert.equal(com({}).pode, true);
  assert.equal(com({ cobranca: paga({ status: 'PENDENTE' }) }).codigo, 'NAO_PAGA');
  assert.equal(com({ cobranca: paga({ status: 'ESTORNADO' }) }).codigo, 'JA_ESTORNADA');
  assert.equal(com({ cobranca: paga({ provedorCobrancaId: null }) }).codigo, 'SEM_PROVEDOR');
  assert.equal(com({ provedorAtual: null }).codigo, 'SEM_CONTA');
  assert.equal(com({ provedorAtual: 'ASAAS' }).codigo, 'PROVEDOR_MUDOU');
  assert.equal(situacaoDoEstorno({ cobranca: null }).codigo, 'NAO_ENCONTRADA');
});

test('venda, pedido e pacote ativos pedem o cancelamento antes', () => {
  assert.equal(com({ cobranca: paga({ origem: 'VENDA' }), origem: { status: 'COMPLETED' } }).codigo, 'ORIGEM_ATIVA');
  assert.equal(com({ cobranca: paga({ origem: 'PEDIDO' }), origem: { status: 'PAGO' } }).codigo, 'ORIGEM_ATIVA');
  assert.equal(com({ cobranca: paga({ origem: 'PACOTE' }), origem: { status: 'ATIVO' } }).codigo, 'ORIGEM_ATIVA');
});

test('origem cancelada, inexistente ou paga em dobro devolve direto', () => {
  assert.equal(com({ cobranca: paga({ origem: 'VENDA' }), origem: { status: 'CANCELLED' } }).modo, 'DIRETO');
  assert.equal(com({ cobranca: paga({ origem: 'PEDIDO' }), origem: { status: 'CANCELADO' } }).modo, 'DIRETO');
  assert.equal(com({ cobranca: paga({ origem: 'PACOTE' }), origem: { status: 'CANCELADO' } }).modo, 'DIRETO');
  assert.equal(com({ cobranca: paga({ origem: 'VENDA' }), origem: null }).modo, 'DIRETO');
  assert.equal(com({ cobranca: paga({ origem: 'PEDIDO' }), origem: { status: 'PAGO' }, emDobro: true }).modo, 'DIRETO');
});

test('sinal: so de horario cancelado, pelo caminho da agenda', () => {
  const c = paga({ origem: 'AGENDAMENTO' });
  const ag = (status, extra = {}) => ({ status, sinalStatus: 'PAGO', sinalCobrancaId: 'c1', ...extra });
  assert.equal(com({ cobranca: c, origem: ag('CANCELED') }).modo, 'SINAL');
  assert.equal(com({ cobranca: c, origem: ag('CONFIRMED') }).codigo, 'ORIGEM_ATIVA');
  assert.equal(com({ cobranca: c, origem: ag('COMPLETED') }).codigo, 'JA_CONCLUIDO');
  // Horario que ja nao aponta para esta cobranca (sinal refeito): devolve direto.
  assert.equal(com({ cobranca: c, origem: ag('CONFIRMED', { sinalCobrancaId: 'outra' }) }).modo, 'DIRETO');
});
