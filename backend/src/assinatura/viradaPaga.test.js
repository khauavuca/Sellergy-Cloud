// A tela de pagamento e o webhook do Asaas podem confirmar a mesma cobranca
// ao mesmo tempo. So um deles pode contar como "pagou agora" (aviso, periodo,
// bonus de cupom). Banco falso em memoria: devolve copias (como o Prisma) e
// o updateMany confere e grava de uma vez.
const test = require('node:test');
const assert = require('node:assert');

const linhas = [];
const casa = (l, where) => Object.entries(where).every(([k, v]) => (v && typeof v === 'object' && 'not' in v ? l[k] !== v.not : l[k] === v));
const pausa = () => new Promise((r) => setImmediate(r));
const fakePrisma = {
  faturaAssinatura: {
    async findFirst({ where }) { await pausa(); const l = linhas.find((x) => casa(x, where)); return l ? { ...l } : null; },
    async findUnique({ where }) { await pausa(); const l = linhas.find((x) => x.id === where.id); return l ? { ...l } : null; },
    async updateMany({ where, data }) {
      // Atomico como no Postgres: confere e grava sem pausa no meio.
      const alvo = linhas.filter((l) => casa(l, where));
      alvo.forEach((l) => Object.assign(l, data));
      await pausa();
      return { count: alvo.length };
    },
    async update({ where, data }) { await pausa(); const l = linhas.find((x) => x.id === where.id); Object.assign(l, data); return { ...l }; },
    async create({ data }) { await pausa(); const l = { id: `f${linhas.length + 1}`, ...data }; linhas.push(l); return { ...l }; },
  },
};
require.cache[require.resolve('../prisma')] = { id: 'prisma', filename: require.resolve('../prisma'), loaded: true, exports: fakePrisma };
const { sincronizarCobranca } = require('./cobranca');

test('tela e webhook juntos: so uma chamada vira a fatura para PAGA', async () => {
  linhas.length = 0;
  linhas.push({ id: 'f1', clienteId: 'c1', competencia: '2026-12', status: 'ABERTA', cobrancaExternaId: 'pay_1', pagaEm: null });
  const pg = { id: 'pay_1', value: 119, dueDate: '2026-12-13', status: 'RECEIVED', paymentDate: '2026-12-11', transactionReceiptUrl: 'https://asaas/r/1' };
  const [a, b] = await Promise.all([sincronizarCobranca('c1', pg), sincronizarCobranca('c1', pg)]);
  const viraram = [a, b].filter((f) => f.status === 'PAGA' && f.statusAnterior !== 'PAGA');
  assert.strictEqual(viraram.length, 1);
  assert.strictEqual(linhas[0].status, 'PAGA');
  assert.strictEqual(linhas[0].reciboUrl, 'https://asaas/r/1');
});

test('evento repetido depois de pago nao conta de novo', async () => {
  const pg = { id: 'pay_1', value: 119, dueDate: '2026-12-13', status: 'CONFIRMED' };
  const f = await sincronizarCobranca('c1', pg);
  assert.strictEqual(f.statusAnterior, 'PAGA');
});

test('vencido chegando depois de pago nao despaga', async () => {
  const f = await sincronizarCobranca('c1', { id: 'pay_1', value: 119, dueDate: '2026-12-13', status: 'OVERDUE' });
  assert.strictEqual(f.status, 'PAGA');
});

test('cobranca apagada no Asaas (deleted, status PENDING) cancela a fatura em aberto', async () => {
  linhas.length = 0;
  linhas.push({ id: 'f9', clienteId: 'c9', competencia: '2026-12', status: 'ABERTA', cobrancaExternaId: 'pay_9', pagaEm: null });
  const f = await sincronizarCobranca('c9', { id: 'pay_9', value: 119, dueDate: '2026-12-13', status: 'PENDING', deleted: true });
  assert.strictEqual(f.status, 'CANCELADA');
  assert.strictEqual(linhas[0].status, 'CANCELADA');
});

test('fatura do mes reaproveitada por outra cobranca zera periodo, bonus e recibo da anterior', async () => {
  linhas.length = 0;
  linhas.push({ id: 'f8', clienteId: 'c8', competencia: '2026-12', status: 'CANCELADA', cobrancaExternaId: 'pay_velha', pagaEm: null,
    periodoInicio: new Date('2026-12-11'), periodoFim: new Date('2028-01-11'), bonusMeses: 1, cupomCodigo: 'X', reciboUrl: 'https://velho' });
  const f = await sincronizarCobranca('c8', { id: 'pay_nova', value: 119, dueDate: '2026-12-20', status: 'PENDING' });
  assert.strictEqual(f.cobrancaExternaId, 'pay_nova');
  assert.strictEqual(linhas[0].periodoInicio, null);
  assert.strictEqual(linhas[0].periodoFim, null);
  assert.strictEqual(linhas[0].bonusMeses, 0);
  assert.strictEqual(linhas[0].reciboUrl, null);
});
