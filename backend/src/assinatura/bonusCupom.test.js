// Cupom de meses gratis no anual: o bonus entra uma vez so no periodo da
// primeira fatura paga e empurra a renovacao no Asaas. Banco e Asaas falsos.
const test = require('node:test');
const assert = require('node:assert');

const db = { cliente: null, faturas: [] };
const asaasChamadas = [];
const fakePrisma = {
  cliente: {
    async updateMany({ where, data }) {
      const ok = db.cliente.id === where.id && db.cliente.bonusPendenteMeses === where.bonusPendenteMeses;
      if (ok) Object.assign(db.cliente, data);
      return { count: ok ? 1 : 0 };
    },
    async update({ data }) { Object.assign(db.cliente, data); return { ...db.cliente }; },
  },
  faturaAssinatura: {
    async findUnique({ where }) {
      const f = db.faturas.find((x) => x.id === where.id);
      return f ? { ...f, cliente: { ...db.cliente } } : null;
    },
    async update({ where, data }) { const f = db.faturas.find((x) => x.id === where.id); Object.assign(f, data); return { ...f }; },
    async updateMany({ where, data }) {
      const f = db.faturas.find((x) => x.id === where.id && (where.periodoInicio !== null || !x.periodoInicio));
      if (f) Object.assign(f, data);
      return { count: f ? 1 : 0 };
    },
    async aggregate() {
      const fins = db.faturas.filter((f) => f.status === 'PAGA' && f.periodoFim).map((f) => f.periodoFim.getTime());
      return { _max: { periodoFim: fins.length ? new Date(Math.max(...fins)) : null } };
    },
    async findMany() { return db.faturas.filter((f) => f.status === 'PAGA' && f.bonusMeses > 0 && !f.bonusAplicadoEm).map((f) => ({ id: f.id })); },
  },
};
const fakeAsaas = {
  ativo: () => true,
  dataIso: (d) => new Date(d).toISOString().slice(0, 10),
  async atualizarProximoVencimento(id, d) { asaasChamadas.push(['assinatura', id, fakeAsaas.dataIso(d)]); },
  async cobrancasDaAssinatura() { return [{ id: 'pay_1', status: 'RECEIVED', dueDate: '2026-12-25' }, { id: 'pay_2', status: 'PENDING', dueDate: '2027-12-25' }]; },
  async atualizarVencimentoCobranca(id, d) { asaasChamadas.push(['cobranca', id, fakeAsaas.dataIso(d)]); },
};
const stub = (rel, exp) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: exp }; };
stub('../prisma', fakePrisma);
stub('./asaasPlataforma', fakeAsaas);
const { registrarPeriodoPago, aplicarBonusPendentes } = require('./cobranca');

test('anual com 1 mes gratis: periodo de 13 meses e renovacao empurrada', async () => {
  db.cliente = { id: 'c1', cicloAssinatura: 'ANUAL', plano: 'PRO', mensalidade: 0, cupomPendente: 'ANUAL1', bonusPendenteMeses: 1, asaasAssinaturaId: 'sub_1' };
  db.faturas = [{ id: 'f1', clienteId: 'c1', status: 'PAGA', valor: 1142.4, vencimento: new Date('2026-12-25T15:00:00Z'), periodoInicio: null, cobrancaExternaId: 'pay_1', bonusMeses: 0, bonusAplicadoEm: null }];
  await Promise.all([registrarPeriodoPago('f1'), registrarPeriodoPago('f1')]);
  const f = db.faturas[0];
  assert.equal(f.periodoFim.toISOString().slice(0, 10), '2028-01-25');
  assert.equal(f.bonusMeses, 1);
  assert.equal(f.cupomCodigo, 'ANUAL1');
  assert.ok(f.bonusAplicadoEm);
  assert.equal(db.cliente.bonusPendenteMeses, 0);
  assert.equal(db.cliente.periodoPagoAte.toISOString().slice(0, 10), '2028-01-25');
  assert.deepEqual(asaasChamadas, [['assinatura', 'sub_1', '2028-01-25'], ['cobranca', 'pay_2', '2028-01-25']]);
});

test('Asaas fora do ar: a rotina repete o bonus depois', async () => {
  asaasChamadas.length = 0;
  db.cliente = { id: 'c2', cicloAssinatura: 'ANUAL', plano: 'PRO', mensalidade: 0, cupomPendente: 'ANUAL1', bonusPendenteMeses: 1, asaasAssinaturaId: 'sub_2' };
  db.faturas = [{ id: 'f2', clienteId: 'c2', status: 'PAGA', valor: 1142.4, vencimento: new Date('2026-12-25T15:00:00Z'), periodoInicio: null, cobrancaExternaId: 'pay_1', bonusMeses: 0, bonusAplicadoEm: null }];
  const original = fakeAsaas.atualizarProximoVencimento;
  fakeAsaas.atualizarProximoVencimento = async () => { throw Object.assign(new Error('fora'), { status: 503 }); };
  await registrarPeriodoPago('f2');
  assert.equal(db.faturas[0].bonusAplicadoEm, null);
  assert.equal(db.faturas[0].bonusMeses, 1);
  fakeAsaas.atualizarProximoVencimento = original;
  assert.equal(await aplicarBonusPendentes(), 1);
  assert.ok(db.faturas[0].bonusAplicadoEm);
  assert.deepEqual(asaasChamadas[0], ['assinatura', 'sub_2', '2028-01-25']);
});

test('mensal nunca ganha bonus', async () => {
  db.cliente = { id: 'c3', cicloAssinatura: 'MENSAL', cupomPendente: null, bonusPendenteMeses: 0, asaasAssinaturaId: 'sub_3' };
  db.faturas = [{ id: 'f3', clienteId: 'c3', status: 'PAGA', vencimento: new Date('2026-12-25T15:00:00Z'), periodoInicio: null, bonusMeses: 0 }];
  await registrarPeriodoPago('f3');
  assert.equal(db.faturas[0].periodoFim.toISOString().slice(0, 10), '2027-01-25');
  assert.equal(db.faturas[0].bonusMeses, 0);
});

test('mensalidade em aberto paga depois de trocar pro anual: 1 mes e sem bonus', async () => {
  asaasChamadas.length = 0;
  db.cliente = { id: 'c4', cicloAssinatura: 'ANUAL', plano: 'PRO', mensalidade: 0, cupomPendente: 'ANUAL1', bonusPendenteMeses: 1, asaasAssinaturaId: 'sub_4' };
  db.faturas = [{ id: 'f4', clienteId: 'c4', status: 'PAGA', valor: 119, vencimento: new Date('2026-12-25T15:00:00Z'), periodoInicio: null, bonusMeses: 0 }];
  await registrarPeriodoPago('f4');
  assert.equal(db.faturas[0].periodoFim.toISOString().slice(0, 10), '2027-01-25');
  assert.equal(db.faturas[0].bonusMeses, 0);
  assert.equal(db.cliente.bonusPendenteMeses, 1);
  assert.deepEqual(asaasChamadas, []);
});
