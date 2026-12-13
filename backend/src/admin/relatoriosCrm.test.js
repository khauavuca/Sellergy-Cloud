const test = require('node:test');
const assert = require('node:assert/strict');
const { resumirVendas } = require('./relatorioVendas');

// saudeLojas.js carrega o prisma no topo: troca por um vazio so pra ler as funcoes puras.
const caminhoPrisma = require.resolve('../prisma');
require.cache[caminhoPrisma] = { id: caminhoPrisma, filename: caminhoPrisma, loaded: true, exports: {} };
const { notaDeSaude, montarFluxo, somarPor, periodoValido } = require('./saudeLojas');

const agora = new Date(2026, 11, 12, 12);
const precos = { BASIC: 100, PRO: 200 };
const valorDoCiclo = (plano, ciclo, mensalidade) => {
  const mensal = mensalidade > 0 ? mensalidade : precos[plano];
  return ciclo === 'ANUAL' ? mensal * 12 * 0.8 : mensal;
};
const base = { valorDoCiclo, nomeDoPlano: (p) => `Plano ${p}`, agora };

test('vendas: MRR soma pagantes (anual dividido por 12) e ignora teste e cancelado', () => {
  const clientes = [
    { id: 'a', nome: 'A', plano: 'BASIC', cicloAssinatura: 'MENSAL', mensalidade: 0, statusAssinatura: 'ATIVA', criadoEm: new Date(2026, 9, 1) },
    { id: 'b', nome: 'B', plano: 'PRO', cicloAssinatura: 'ANUAL', mensalidade: 0, statusAssinatura: 'ATRASADA', criadoEm: new Date(2026, 10, 3) },
    { id: 'c', nome: 'C', plano: 'PRO', cicloAssinatura: 'MENSAL', mensalidade: 0, statusAssinatura: 'TRIAL', criadoEm: new Date(2026, 11, 2) },
    { id: 'd', nome: 'D', plano: 'BASIC', cicloAssinatura: 'MENSAL', mensalidade: 0, statusAssinatura: 'CANCELADA', criadoEm: new Date(2026, 8, 1), canceladoEm: new Date(2026, 11, 5), motivoCancelamento: 'Caro' },
  ];
  const faturas = [
    { clienteId: 'a', valor: 100, status: 'PAGA', pagaEm: new Date(2026, 10, 5) },
    { clienteId: 'a', valor: 100, status: 'PAGA', pagaEm: new Date(2026, 11, 5) },
    { clienteId: 'b', valor: 1920, status: 'PAGA', pagaEm: new Date(2026, 10, 4) },
    { clienteId: 'b', valor: 50, status: 'VENCIDA', pagaEm: null },
    { clienteId: 'd', valor: 100, status: 'PAGA', pagaEm: new Date(2026, 8, 2) },
  ];
  const r = resumirVendas({ ...base, clientes, faturas });
  assert.equal(r.kpis.mrr, 260);
  assert.equal(r.kpis.arr, 3120);
  assert.equal(r.kpis.pagantes, 2);
  assert.equal(r.kpis.ticketMedio, 130);
  assert.equal(r.kpis.emTeste, 1);
  assert.equal(r.kpis.canceladosNoMes, 1);
  assert.equal(r.kpis.churnPct, 33.3);
  assert.equal(r.kpis.recebidoNoMes, 100);
  assert.equal(r.kpis.recebidoMesAnterior, 2020);
  assert.equal(r.kpis.vencido, 50);
  assert.equal(r.kpis.recebidoTotal, 2220);
  assert.equal(r.kpis.ltvMedio, 740);
  assert.equal(r.porMes.length, 12);
  const nov = r.porMes.find((m) => m.mes === '2026-11');
  assert.deepEqual([nov.recebido, nov.novosPagantes, nov.cadastros], [2020, 2, 1]);
  assert.equal(r.porMes.at(-1).cancelamentos, 1);
  assert.deepEqual(r.porPlano.map((p) => [p.nome, p.clientes, p.mrr]), [['Plano PRO', 1, 160], ['Plano BASIC', 1, 100]]);
  assert.equal(r.cancelamentos[0].motivo, 'Caro');
  assert.equal(r.clientes[0].id, 'b');
  assert.equal(r.funil.cadastros, 3);
  assert.equal(r.funil.pagaram, 2);
});

test('vendas: sem cliente nenhum nao quebra', () => {
  const r = resumirVendas({ ...base, clientes: [], faturas: [] });
  assert.equal(r.kpis.mrr, 0);
  assert.equal(r.kpis.churnPct, 0);
  assert.deepEqual(r.clientes, []);
});

test('saude: nota segue erros e dias sem uso', () => {
  assert.equal(notaDeSaude({ visitas: 0 }).nivel, 'sem-dados');
  assert.equal(notaDeSaude({ visitas: 100, errosTela: 0, errosApi: 2, diasSemUso: 0, diasAtivos: 10 }).nivel, 'boa');
  assert.equal(notaDeSaude({ visitas: 100, errosTela: 3, errosApi: 0, diasSemUso: 0, diasAtivos: 10 }).nivel, 'atencao');
  assert.equal(notaDeSaude({ visitas: 100, errosTela: 0, errosApi: 30, diasSemUso: 0, diasAtivos: 10 }).nivel, 'critica');
  assert.equal(notaDeSaude({ visitas: 100, errosTela: 0, errosApi: 0, diasSemUso: 20, diasAtivos: 3 }).nivel, 'critica');
  assert.equal(notaDeSaude({ visitas: 100, errosTela: 0, errosApi: 0, diasSemUso: 6, diasAtivos: 3 }).nivel, 'atencao');
});

test('saude: fluxo agrupa por origem com a porcentagem de cada destino', () => {
  const f = montarFluxo([
    { chave: '/a', chave2: '/b', quantidade: 6 },
    { chave: '/a', chave2: '/c', quantidade: 3 },
    { chave: '/a', chave2: '/d', quantidade: 1 },
    { chave: '/a', chave2: '/e', quantidade: 0 },
    { chave: '/b', chave2: '/a', quantidade: 2 },
  ]);
  assert.equal(f[0].de, '/a');
  assert.deepEqual(f[0].para.map((p) => [p.tela, p.pct]), [['/b', 60], ['/c', 30], ['/d', 10]]);
  assert.equal(f[1].total, 2);
});

test('saude: soma dias diferentes e valida o periodo', () => {
  const s = somarPor([{ chave: '/a', quantidade: 2, segundos: 10, ultimoEm: new Date(1) }, { chave: '/a', quantidade: 3, segundos: 5, ultimoEm: new Date(9) }], (l) => l.chave);
  assert.deepEqual([s[0].quantidade, s[0].segundos, s[0].ultimoEm.getTime()], [5, 15, 9]);
  assert.equal(periodoValido('7'), 7);
  assert.equal(periodoValido('abc'), 30);
});
