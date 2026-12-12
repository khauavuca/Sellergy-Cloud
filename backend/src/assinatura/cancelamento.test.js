// Cancelar com periodo pago: agenda; ate 7 dias do 1o pagamento: estorna e
// encerra; estorno recusado: agenda e anota pro suporte. Banco, Asaas e
// avisos falsos em memoria.
const test = require('node:test');
const assert = require('node:assert');

const db = { cliente: null, faturas: [] };
const avisos = [];
const estornos = [];
let estornoFalha = null;
const aplica = (alvo, data) => Object.assign(alvo, data);
const fakePrisma = {
  cliente: {
    async findUnique() { return db.cliente ? { ...db.cliente } : null; },
    async update({ data }) { aplica(db.cliente, data); return { ...db.cliente }; },
    async updateMany({ where, data }) {
      const ok = where.arrependimentoUsadoEm === null ? !db.cliente.arrependimentoUsadoEm : true;
      if (ok) aplica(db.cliente, data);
      return { count: ok ? 1 : 0 };
    },
    async findMany({ where }) {
      const c = db.cliente;
      const vence = c.cancelamentoAgendadoPara && c.cancelamentoAgendadoPara <= where.cancelamentoAgendadoPara.lte && c.statusAssinatura !== 'CANCELADA';
      return vence ? [{ id: c.id }] : [];
    },
  },
  faturaAssinatura: {
    async updateMany({ where, data }) {
      const alvo = db.faturas.filter((f) => f.status === where.status);
      alvo.forEach((f) => aplica(f, data));
      return { count: alvo.length };
    },
    async findMany({ where }) { return db.faturas.filter((f) => f.status === where.status).map((f) => ({ ...f })); },
    async findFirst() { return null; },
    async aggregate() {
      const fins = db.faturas.filter((f) => f.status === 'PAGA' && f.periodoFim).map((f) => f.periodoFim.getTime());
      return { _max: { periodoFim: fins.length ? new Date(Math.max(...fins)) : null } };
    },
    async update({ where, data }) { const f = db.faturas.find((x) => x.id === where.id); aplica(f, data); return { ...f }; },
  },
};
const fakeAsaas = {
  ativo: () => true,
  async cancelarAssinatura() {},
  async estornarCobranca(id) {
    if (estornoFalha) throw Object.assign(new Error(estornoFalha), { status: 400 });
    estornos.push(id);
  },
};
const stub = (rel, exp) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: exp }; };
stub('../prisma', fakePrisma);
stub('./asaasPlataforma', fakeAsaas);
stub('./avisos', { avisar: async (id, a) => { avisos.push(a); } });
const { cancelarAssinatura, encerrarCancelamentosAgendados, faturaDeArrependimento } = require('./cobranca');

const AGORA = new Date('2027-03-10T15:00:00Z');
const dias = (n) => new Date(AGORA.getTime() + n * 86400000);
function preparar({ pagaHaDias, pagas = 1, periodoPagoAte = dias(20) }) {
  avisos.length = 0; estornos.length = 0; estornoFalha = null;
  db.cliente = { id: 'c1', statusAssinatura: 'ATIVA', asaasAssinaturaId: 'sub_1', trialAte: null, cupomPendente: null, periodoPagoAte, cancelamentoAgendadoPara: null, arrependimentoUsadoEm: null };
  db.faturas = Array.from({ length: pagas }, (_, i) => ({ id: `f${i}`, status: 'PAGA', valor: 119, pagaEm: dias(-pagaHaDias - i * 30), cobrancaExternaId: `pay_${i}`, periodoFim: periodoPagoAte }));
}

test('faturaDeArrependimento: so a 1a paga, pelo Asaas, ate 7 dias', () => {
  const f = { valor: 119, pagaEm: dias(-7), cobrancaExternaId: 'pay' };
  assert.ok(faturaDeArrependimento([f], AGORA));
  assert.equal(faturaDeArrependimento([{ ...f, pagaEm: dias(-8) }], AGORA), null);
  assert.equal(faturaDeArrependimento([f, f], AGORA), null);
  assert.equal(faturaDeArrependimento([{ ...f, cobrancaExternaId: null }], AGORA), null);
  assert.equal(faturaDeArrependimento([], AGORA), null);
});

test('com periodo pago e fora dos 7 dias: agenda e segue ativa', async () => {
  preparar({ pagaHaDias: 10 });
  const r = await cancelarAssinatura('c1', { agora: AGORA });
  assert.equal(r.estorno, null);
  assert.equal(db.cliente.statusAssinatura, 'ATIVA');
  assert.equal(db.cliente.asaasAssinaturaId, null);
  assert.equal(db.cliente.cancelamentoAgendadoPara.getTime(), dias(20).getTime());
  assert.equal(avisos[0].titulo, 'Cancelamento agendado');
  assert.deepEqual(estornos, []);
  // a rotina encerra quando o periodo acaba
  assert.equal(await encerrarCancelamentosAgendados(dias(19)), 0);
  assert.equal(await encerrarCancelamentosAgendados(dias(21)), 1);
  assert.equal(db.cliente.statusAssinatura, 'CANCELADA');
  assert.equal(db.cliente.cancelamentoAgendadoPara, null);
});

test('ate 7 dias do 1o pagamento: estorna tudo e encerra na hora', async () => {
  preparar({ pagaHaDias: 3 });
  const r = await cancelarAssinatura('c1', { agora: AGORA });
  assert.deepEqual(r.estorno, { ok: true, valor: 119 });
  assert.deepEqual(estornos, ['pay_0']);
  assert.equal(db.cliente.statusAssinatura, 'CANCELADA');
  assert.equal(db.cliente.cancelamentoAgendadoPara, null);
  assert.match(avisos[0].titulo, /pagamento devolvido/);
  // o periodo pago sai na hora (sem esperar o webhook do estorno)
  assert.equal(db.faturas[0].status, 'CANCELADA');
  assert.equal(db.cliente.periodoPagoAte, null);
  assert.ok(db.cliente.arrependimentoUsadoEm);
});

test('estorno de 7 dias vale uma vez por conta', async () => {
  preparar({ pagaHaDias: 3 });
  db.cliente.arrependimentoUsadoEm = dias(-40);
  const r = await cancelarAssinatura('c1', { agora: AGORA });
  assert.equal(r.estorno, null);
  assert.deepEqual(estornos, []);
  assert.ok(db.cliente.cancelamentoAgendadoPara);
});

test('dois pedidos juntos estornam uma vez so', async () => {
  preparar({ pagaHaDias: 3 });
  await Promise.all([cancelarAssinatura('c1', { agora: AGORA }), cancelarAssinatura('c1', { agora: AGORA })]);
  assert.deepEqual(estornos, ['pay_0']);
});

test('Asaas recusa o estorno: encerra, anota na fatura e avisa', async () => {
  preparar({ pagaHaDias: 3 });
  estornoFalha = 'Boleto nao pode ser estornado';
  const r = await cancelarAssinatura('c1', { agora: AGORA });
  assert.equal(r.estorno.ok, false);
  assert.equal(db.faturas[0].estornoErro, 'Boleto nao pode ser estornado');
  // quem pediu o dinheiro de volta nao segue usando (nem da pra "manter")
  assert.equal(db.cliente.statusAssinatura, 'CANCELADA');
  assert.equal(db.cliente.cancelamentoAgendadoPara, null);
  assert.match(avisos[0].mensagem, /Nossa equipe vai fazer o estorno/);
});

test('pelo CRM (imediato): encerra na hora e nao estorna', async () => {
  preparar({ pagaHaDias: 3 });
  const r = await cancelarAssinatura('c1', { agora: AGORA, imediato: true });
  assert.equal(r.estorno, null);
  assert.deepEqual(estornos, []);
  assert.equal(db.cliente.statusAssinatura, 'CANCELADA');
});

test('sem periodo pago: encerra na hora', async () => {
  preparar({ pagaHaDias: 40, pagas: 2, periodoPagoAte: dias(-2) });
  await cancelarAssinatura('c1', { agora: AGORA });
  assert.equal(db.cliente.statusAssinatura, 'CANCELADA');
});
