// Nota fiscal: cancelamento no estorno e conferencia das notas em andamento.
// Banco e Asaas falsos em memoria.
const test = require('node:test');
const assert = require('node:assert');

const faturas = [];
const cancelamentos = [];
let cancelarFalha = null;
const notasNoAsaas = {};
const codigos = {
  servico: [{ codigo: '010501', descricao: 'Licenciamento' }],
  nbs: [{ codigo: '1.1103.22.00', descricao: 'Licenciamento de uso' }],
  cst: [{ codigo: '000', descricao: 'Tributacao integral' }],
  classificacao: [{ codigo: '000001', descricao: 'Integral', cst: '000' }, { codigo: '200001', descricao: 'Reduzida', cst: '200' }],
  indicador: [{ codigo: '030101', descricao: 'Servicos diversos' }],
};
const fakePrisma = {
  faturaAssinatura: {
    async findUnique({ where }) { const f = faturas.find((x) => x.id === where.id); return f ? { ...f } : null; },
    async findMany({ where }) { return faturas.filter((f) => f.notaFiscalId && where.notaFiscalStatus.in.includes(f.notaFiscalStatus)).map((f) => ({ ...f })); },
    async update({ where, data }) { const f = faturas.find((x) => x.id === where.id); Object.assign(f, data); return { ...f }; },
  },
};
const fakeAsaas = {
  ativo: () => true,
  async cancelarNotaFiscal(id) {
    if (cancelarFalha) throw Object.assign(new Error(cancelarFalha), { status: 400 });
    cancelamentos.push(id);
    return { id, status: 'PROCESSING_CANCELLATION' };
  },
  async consultarNotaFiscal(id) { return notasNoAsaas[id]; },
  async buscarCodigosFiscais(tipo, busca) {
    if (busca === 'fora') throw new Error('rede');
    return codigos[tipo].filter((c) => c.codigo === busca);
  },
};
const stub = (rel, exp) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: exp }; };
stub('../prisma', fakePrisma);
stub('./asaasPlataforma', fakeAsaas);
const { cancelarNotaDaFatura, atualizarNotasEmAndamento, conferirCodigos } = require('./notaFiscal');

function preparar(lista) { faturas.length = 0; faturas.push(...lista); cancelamentos.length = 0; cancelarFalha = null; }

test('estorno cancela a nota emitida e nao repete', async () => {
  preparar([{ id: 'f1', notaFiscalId: 'inv_1', notaFiscalStatus: 'AUTHORIZED' }]);
  assert.equal(await cancelarNotaDaFatura('f1'), true);
  assert.deepEqual(cancelamentos, ['inv_1']);
  assert.equal(faturas[0].notaFiscalStatus, 'PROCESSING_CANCELLATION');
  assert.equal(await cancelarNotaDaFatura('f1'), false);
  assert.equal(cancelamentos.length, 1);
});

test('fatura sem nota, ou com nota recusada, nao chama o Asaas', async () => {
  preparar([{ id: 'f1', notaFiscalId: null, notaFiscalStatus: null }, { id: 'f2', notaFiscalId: 'inv_2', notaFiscalStatus: 'ERROR' }]);
  assert.equal(await cancelarNotaDaFatura('f1'), false);
  assert.equal(await cancelarNotaDaFatura('f2'), false);
  assert.equal(cancelamentos.length, 0);
});

test('Asaas recusa cancelar a nota: fica anotado na fatura', async () => {
  preparar([{ id: 'f1', notaFiscalId: 'inv_1', notaFiscalStatus: 'AUTHORIZED' }]);
  cancelarFalha = 'Prazo de cancelamento vencido.';
  assert.equal(await cancelarNotaDaFatura('f1'), false);
  assert.equal(faturas[0].notaFiscalStatus, 'AUTHORIZED');
  assert.match(faturas[0].notaFiscalErro, /nota não foi cancelada: Prazo/);
});

test('rotina: nota recusada depois e cancelamento negado aparecem na fatura', async () => {
  preparar([
    { id: 'f1', notaFiscalId: 'inv_1', notaFiscalStatus: 'SCHEDULED' },
    { id: 'f2', notaFiscalId: 'inv_2', notaFiscalStatus: 'PROCESSING_CANCELLATION' },
    { id: 'f3', notaFiscalId: 'inv_3', notaFiscalStatus: 'SCHEDULED' },
    { id: 'f4', notaFiscalId: 'inv_4', notaFiscalStatus: 'AUTHORIZED' },
  ]);
  notasNoAsaas.inv_1 = { status: 'ERROR', statusDescription: 'Código de serviço inválido.' };
  notasNoAsaas.inv_2 = { status: 'CANCELLATION_DENIED', statusDescription: 'Fora do prazo.' };
  notasNoAsaas.inv_3 = { status: 'AUTHORIZED' };
  assert.equal(await atualizarNotasEmAndamento(), 3);
  assert.match(faturas[0].notaFiscalErro, /Nota recusada: Código de serviço/);
  assert.match(faturas[1].notaFiscalErro, /Cancelamento da nota negado: Fora do prazo/);
  assert.equal(faturas[2].notaFiscalStatus, 'AUTHORIZED');
  assert.equal(faturas[2].notaFiscalErro, undefined);
});

test('codigos: acusa o que o Asaas nao conhece e classificacao de outro CST', async () => {
  const boa = { regime: 'MEI', servicoCodigo: '010501', nbs: '1.1103.22.00', cst: '000', classificacaoTributaria: '000001', indicadorOperacao: '030101' };
  assert.deepEqual(await conferirCodigos(boa), []);
  assert.deepEqual((await conferirCodigos({ ...boa, servicoCodigo: '999999', indicadorOperacao: '111111' })).sort(), ['indicadorOperacao', 'servicoCodigo']);
  assert.deepEqual(await conferirCodigos({ ...boa, cst: '000', classificacaoTributaria: '200001' }), ['classificacaoTributaria']);
  // Asaas fora do ar nao bloqueia; campo vazio nao e conferido
  assert.deepEqual(await conferirCodigos({ regime: 'MEI', servicoCodigo: 'fora', nbs: '' }), []);
});
