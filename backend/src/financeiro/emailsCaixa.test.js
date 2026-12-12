const test = require('node:test');
const assert = require('node:assert/strict');

// Sem banco: as funcoes testadas aqui sao puras.
require.cache[require.resolve('../prisma')] = { id: require.resolve('../prisma'), filename: require.resolve('../prisma'), loaded: true, exports: {} };
const { montarResumoDiario, montarFechamentoMensal, diaTeveMovimento, intervaloDeOntem } = require('./emailsCaixa');
const { montarEmail } = require('../utils/emailModelo');
const { montarBoasVindas, montarComprovanteAssinatura } = require('../assinatura/emailsConta');

const resumo = (extra = {}) => ({
  vendas: { qtd: 3, total: 300, canceladas: 1, porMetodo: [{ metodo: 'PIX', qtd: 2, total: 200 }, { metodo: 'DINHEIRO', qtd: 1, total: 100 }] },
  despesas: { qtd: 1, total: 50 },
  caixa: { sangrias: 20, suprimentos: 0, sessoesFechadas: 1, conferidos: 1, diferenca: -5 },
  ...extra,
});

test('resumo do dia: total, formas de recebimento e saldo', () => {
  const e = montarEmail(montarResumoDiario({ nomeNegocio: 'Loja <b>', dia: new Date('2026-12-09T15:00:00Z'), resumo: resumo() }));
  assert.match(e.assunto, /Resumo do dia 09\/12\/2026: R\$\s300,00 em vendas/);
  assert.match(e.texto, /Pix: R\$\s200,00/);
  assert.match(e.texto, /Saldo do dia \(vendas menos despesas\): R\$\s250,00/);
  assert.match(e.texto, /Vendas canceladas: 1/);
  assert.ok(e.html.includes('Loja &lt;b&gt;'), 'nome do negocio escapado');
  assert.ok(!e.html.includes('Suprimentos'), 'linha zerada nao aparece');
});

test('dia sem movimento nao gera e-mail', () => {
  const vazio = { vendas: { qtd: 0, total: 0, canceladas: 0, porMetodo: [] }, despesas: { qtd: 0, total: 0 }, caixa: { sangrias: 0, suprimentos: 0, sessoesFechadas: 1, conferidos: 0, diferenca: 0 } };
  assert.equal(diaTeveMovimento(vazio), false);
  assert.equal(diaTeveMovimento(resumo()), true);
  assert.equal(diaTeveMovimento({ ...vazio, despesas: { qtd: 1, total: 10 } }), true);
});

test('ontem: do primeiro ao ultimo instante do dia anterior', () => {
  const { inicio, fim } = intervaloDeOntem(new Date(2026, 11, 10, 0, 1));
  assert.equal(inicio.getDate(), 9);
  assert.equal(inicio.getHours(), 0);
  assert.equal(fim.getDate(), 9);
  assert.equal(fim.getHours(), 23);
});

test('fechamento do mes: resultado e link do relatorio', () => {
  const e = montarEmail(montarFechamentoMensal({
    nomeNegocio: 'Loja', ano: 2026, mes: 11,
    dados: { financeiro: { receitaBruta: 1000, despesasVariaveis: 200, despesasFixas: 300, lucroLiquido: 500, margemLiquida: 50 }, vendas: { total: 10, ticketMedio: 100, topProdutos: [{ nome: 'Vestido', quantidade: 4, receita: 400 }] }, caixa: { sessoesFechadas: 20, totalSangrias: 0, totalSuprimentos: 0, diferencaAcumulada: 0 } },
  }));
  assert.match(e.assunto, /Fechamento de novembro de 2026: lucro de R\$\s500,00/);
  assert.match(e.texto, /Resultado do mês: R\$\s500,00/);
  assert.match(e.texto, /Vestido \(4\): R\$\s400,00/);
  assert.ok(e.texto.includes('/app/relatorios/mensais/2026-11'));
});

test('fechamento do mes sem dados nao quebra', () => {
  const e = montarEmail(montarFechamentoMensal({ nomeNegocio: null, ano: 2026, mes: 1, dados: {} }));
  assert.match(e.assunto, /janeiro de 2026/);
  assert.ok(!e.texto.includes('Mais vendidos'));
});

test('boas-vindas: primeiro nome e dias de teste', () => {
  const e = montarEmail(montarBoasVindas({ nomeResponsavel: 'Ana Souza', nomeNegocio: 'Studio Ana', diasDeTeste: 14, trialAte: new Date('2026-12-24T15:00:00Z') }));
  assert.equal(e.assunto, 'Bem-vindo ao Sellergy Cloud, Ana');
  assert.match(e.texto, /14 dias com tudo liberado, sem cartão, até 24\/12\/2026/);
});

test('comprovante da assinatura leva a copia do aceite', () => {
  const e = montarEmail(montarComprovanteAssinatura({
    nomeNegocio: 'Loja', plano: 'Pro', ciclo: 'MENSAL', formaPagamento: 'PIX', valor: 149.9, vencimento: new Date('2026-12-15T15:00:00Z'),
    aceite: { criadoEm: new Date('2026-12-10T18:30:00Z'), versaoTermos: '2026-11-24', ip: '200.1.2.3' }, usuario: { nome: 'Ana', email: 'ana@loja.com' },
  }));
  assert.equal(e.assunto, 'Plano Pro contratado'); // troca de plano; quem contrata agora recebe "Recebemos sua assinatura"
  assert.match(e.texto, /Versão dos Termos: 24\/11\/2026/);
  assert.match(e.texto, /Data e hora: 10\/12\/2026 às 15:30/);
  assert.match(e.texto, /Aceito por: Ana/);
  assert.match(e.texto, /Endereço IP: 200\.1\.2\.3/);
  assert.match(e.texto, /Forma de pagamento: Pix/);
});
