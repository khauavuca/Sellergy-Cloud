const test = require('node:test');
const assert = require('node:assert');

process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN = 'token-de-teste-com-tamanho-bom';
const { valorDoCiclo, diasEntre, REGUA, somarMeses, statusAoAssinar, voltaAoTeste } = require('./cobranca');
const { montarComprovanteAssinatura } = require('./emailsConta');
const { tokenConfere, idDoEvento } = require('./webhookAsaas');

test('valor do ciclo: mensal pelo plano, anual com 20% e mensalidade negociada', () => {
  assert.strictEqual(valorDoCiclo('BASIC', 'MENSAL'), 59);
  assert.strictEqual(valorDoCiclo('PRO', 'ANUAL'), 1142.4); // 119 * 12 * 0,8
  assert.strictEqual(valorDoCiclo('PRO', 'MENSAL', 99), 99);
});

test('somarMeses nao pula mes no dia 31', () => {
  const d = somarMeses(new Date(2026, 0, 31), 1);
  assert.strictEqual(d.getMonth(), 1);
  assert.strictEqual(d.getDate(), 28);
});

test('diasEntre conta dias de calendario em Brasilia', () => {
  const venc = new Date('2026-11-27T15:00:00Z');
  assert.strictEqual(diasEntre(new Date('2026-11-24T12:00:00Z'), venc), -3);
  assert.strictEqual(diasEntre(new Date('2026-11-27T02:00:00Z'), venc), -1); // ainda 26/11 em SP
  assert.strictEqual(diasEntre(new Date('2026-11-30T20:00:00Z'), venc), 3);
});

test('regua cobre antes, no dia e depois do vencimento', () => {
  assert.deepStrictEqual(REGUA, [-3, 0, 1, 3, 7]);
});

test('token do webhook: confere em tempo constante e recusa diferente/vazio', () => {
  assert.ok(tokenConfere('token-de-teste-com-tamanho-bom'));
  assert.ok(!tokenConfere('token-de-teste-com-tamanho-ruim'));
  assert.ok(!tokenConfere(''));
  assert.ok(!tokenConfere(undefined));
});

test('id do evento usa o id do Asaas ou monta um estavel', () => {
  assert.strictEqual(idDoEvento({ id: 'evt_1', event: 'PAYMENT_RECEIVED' }), 'evt_1');
  const a = idDoEvento({ event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', status: 'RECEIVED' } });
  const b = idDoEvento({ event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', status: 'RECEIVED' } });
  assert.strictEqual(a, b);
});

// ---------- fatura casada pela cobranca (id externo) antes da competencia ----------
const { escolherFatura } = require('./cobranca');

test('fatura: casa primeiro pelo id externo da cobranca', () => {
  const porId = { id: 'f1', cobrancaExternaId: 'pay_1', status: 'ABERTA' };
  assert.deepStrictEqual(escolherFatura({ porId, porCompetencia: null, status: 'PAGA' }), { acao: 'atualizar', fatura: porId });
  assert.strictEqual(escolherFatura({ porId: null, porCompetencia: null, status: 'ABERTA' }).acao, 'criar');
});

test('fatura: competencia so adota quando a fatura do mes nao tem id externo', () => {
  const semId = { id: 'f2', cobrancaExternaId: null, status: 'ABERTA' };
  assert.strictEqual(escolherFatura({ porId: null, porCompetencia: semId, status: 'ABERTA' }).acao, 'atualizar');
  // paga a mao e chega o cancelamento da cobranca: nao despaga
  const pagaSemId = { id: 'f3', cobrancaExternaId: null, status: 'PAGA' };
  assert.strictEqual(escolherFatura({ porId: null, porCompetencia: pagaSemId, status: 'CANCELADA' }).acao, 'ignorar');
});

test('fatura: DELETED/estorno de OUTRA cobranca nao cancela a fatura do mes', () => {
  const outra = { id: 'f4', cobrancaExternaId: 'pay_A', status: 'ABERTA' };
  const r = escolherFatura({ porId: null, porCompetencia: outra, status: 'CANCELADA' });
  assert.strictEqual(r.acao, 'ignorar');
  assert.strictEqual(r.fatura, outra);
});

test('fatura: outra cobranca do mes so assume se veio paga (ou a do mes foi cancelada)', () => {
  const aberta = { id: 'f5', cobrancaExternaId: 'pay_A', status: 'ABERTA' };
  assert.strictEqual(escolherFatura({ porId: null, porCompetencia: aberta, status: 'PAGA' }).acao, 'atualizar');
  assert.strictEqual(escolherFatura({ porId: null, porCompetencia: aberta, status: 'ABERTA' }).acao, 'ignorar');
  const paga = { id: 'f6', cobrancaExternaId: 'pay_A', status: 'PAGA' };
  assert.strictEqual(escolherFatura({ porId: null, porCompetencia: paga, status: 'PAGA' }).acao, 'ignorar');
  const cancelada = { id: 'f7', cobrancaExternaId: 'pay_A', status: 'CANCELADA' };
  assert.strictEqual(escolherFatura({ porId: null, porCompetencia: cancelada, status: 'ABERTA' }).acao, 'atualizar');
});

test('assinar nao e pagar: teste e cancelada esperam o 1o pagamento; quem ja assina fica como esta', () => {
  assert.strictEqual(statusAoAssinar('TRIAL'), 'AGUARDANDO_PAGAMENTO');
  assert.strictEqual(statusAoAssinar('CANCELADA'), 'AGUARDANDO_PAGAMENTO');
  assert.strictEqual(statusAoAssinar('AGUARDANDO_PAGAMENTO'), 'AGUARDANDO_PAGAMENTO');
  assert.strictEqual(statusAoAssinar('ATIVA'), 'ATIVA');
  assert.strictEqual(statusAoAssinar('ATRASADA'), 'ATRASADA');
  assert.strictEqual(statusAoAssinar('SUSPENSA'), 'SUSPENSA');
});

test('cancelar antes de pagar volta ao teste so se o teste ainda vale', () => {
  const agora = new Date('2026-12-10T12:00:00Z');
  const amanha = new Date('2026-12-11T12:00:00Z');
  const ontem = new Date('2026-12-09T12:00:00Z');
  assert.ok(voltaAoTeste({ statusAssinatura: 'AGUARDANDO_PAGAMENTO', trialAte: amanha }, agora));
  assert.ok(!voltaAoTeste({ statusAssinatura: 'AGUARDANDO_PAGAMENTO', trialAte: ontem }, agora));
  assert.ok(!voltaAoTeste({ statusAssinatura: 'AGUARDANDO_PAGAMENTO', trialAte: null }, agora));
  assert.ok(!voltaAoTeste({ statusAssinatura: 'ATIVA', trialAte: amanha }, agora));
});

test('e-mail da contratacao: com valor e vencimento e sem dizer confirmada antes do pagamento', () => {
  const email = montarComprovanteAssinatura({
    plano: 'Profissional', ciclo: 'MENSAL', formaPagamento: 'PIX', valor: 119,
    vencimento: new Date('2026-12-13T15:00:00Z'), aceite: null, usuario: null, aguardandoPagamento: true,
  });
  assert.match(email.assunto, /Recebemos sua assinatura/);
  assert.doesNotMatch(email.assunto, /confirmada/);
  assert.match(email.paragrafos[0], /13\/12\/2026/);
  const linhas = email.blocos[0].linhas.map((l) => l.join(': '));
  assert.ok(linhas.some((l) => l.startsWith('Valor da primeira cobrança')));
  assert.ok(linhas.some((l) => l.startsWith('Vencimento')));
});

test('periodo da fatura: do vencimento ate +1 mes ou +12 meses, sem pular mes', () => {
  const { periodoDaFatura } = require('./cobranca');
  const mensal = periodoDaFatura(new Date(2026, 11, 13), 'MENSAL');
  assert.deepStrictEqual([mensal.fim.getFullYear(), mensal.fim.getMonth(), mensal.fim.getDate()], [2027, 0, 13]);
  const anual = periodoDaFatura(new Date(2026, 11, 13), 'ANUAL');
  assert.deepStrictEqual([anual.fim.getFullYear(), anual.fim.getMonth(), anual.fim.getDate()], [2027, 11, 13]);
  const dia31 = periodoDaFatura(new Date(2027, 0, 31), 'MENSAL');
  assert.deepStrictEqual([dia31.fim.getMonth(), dia31.fim.getDate()], [1, 28]);
  const bissexto = periodoDaFatura(new Date(2028, 1, 29), 'ANUAL');
  assert.deepStrictEqual([bissexto.fim.getFullYear(), bissexto.fim.getMonth(), bissexto.fim.getDate()], [2029, 1, 28]);
});

test('regua da primeira cobranca: fala da ativacao e da folga de 3 dias', () => {
  const { textoRegua } = require('./cobranca');
  const f = { valor: 119, vencimento: new Date('2026-12-13T15:00:00Z'), linkPagamento: 'https://asaas/x' };
  assert.match(textoRegua(-3, f, { primeira: true }).mensagem, /fica ativa assim que o pagamento/);
  assert.match(textoRegua(1, f, { primeira: true }).mensagem, /em até 2 dias/);
  assert.strictEqual(textoRegua(3, f, { primeira: true }), null);
  assert.strictEqual(textoRegua(7, f, { primeira: true }), null);
  assert.match(textoRegua(7, f).titulo, /Último aviso/); // renovacao segue igual
});

test('aviso de pagamento confirmado traz ate quando esta pago e o recibo', () => {
  const { textoPagamentoConfirmado } = require('./pagamentoFatura');
  const t = textoPagamentoConfirmado({ valor: 1142.4, periodoPagoAte: new Date('2027-12-13T15:00:00Z'), reciboUrl: 'https://asaas/recibo' });
  assert.strictEqual(t.titulo, 'Pagamento confirmado');
  assert.match(t.mensagem, /R\$ 1\.142,40/);
  assert.match(t.mensagem, /pago até 13\/12\/2027/);
  assert.match(t.mensagem, /https:\/\/asaas\/recibo/);
  assert.doesNotMatch(t.whatsapp, /recibo/); // WhatsApp curto
});

test('cupom de meses gratis: periodo com bonus e o que fica pendente', () => {
  const { periodoDaFatura, bonusAoAssinar, descricaoAssinatura } = require('./cobranca');
  const v = new Date('2026-12-25T15:00:00Z');
  assert.equal(periodoDaFatura(v, 'ANUAL', 1).fim.toISOString().slice(0, 10), '2028-01-25');
  assert.equal(periodoDaFatura(v, 'ANUAL', 0).fim.toISOString().slice(0, 10), '2027-12-25');
  // novo cupom no anual
  assert.deepEqual(bonusAoAssinar({ ciclo: 'ANUAL', bonusMeses: 1, cupomCodigo: 'ANUAL1', atual: {} }), { cupomPendente: 'ANUAL1', bonusPendenteMeses: 1, descartado: null });
  // troca de plano no anual sem cupom novo: mantem
  assert.deepEqual(bonusAoAssinar({ ciclo: 'ANUAL', atual: { cupomPendente: 'ANUAL1', bonusPendenteMeses: 1 } }), { cupomPendente: 'ANUAL1', bonusPendenteMeses: 1, descartado: null });
  // trocou pro mensal antes de pagar: devolve o cupom
  assert.deepEqual(bonusAoAssinar({ ciclo: 'MENSAL', atual: { cupomPendente: 'ANUAL1', bonusPendenteMeses: 1 } }), { cupomPendente: null, bonusPendenteMeses: 0, descartado: 'ANUAL1' });
  // cupom novo no lugar do antigo: devolve o antigo
  assert.equal(bonusAoAssinar({ ciclo: 'ANUAL', bonusMeses: 2, cupomCodigo: 'B2', atual: { cupomPendente: 'ANUAL1', bonusPendenteMeses: 1 } }).descartado, 'ANUAL1');
  assert.match(descricaoAssinatura('PRO', 'ANUAL', { bonusMeses: 1, cupomCodigo: 'ANUAL1' }), /anual\) \+ 1 mês grátis \(cupom ANUAL1\)/);
  assert.doesNotMatch(descricaoAssinatura('PRO', 'ANUAL'), /grátis/);
});

test('cicloDaFatura: conta anual so conta ano quando o valor e de ano', () => {
  const { cicloDaFatura, valorDoCiclo: v } = require('./cobranca');
  const anual = { cicloAssinatura: 'ANUAL', plano: 'PRO', mensalidade: 0 };
  assert.equal(cicloDaFatura(v('PRO', 'ANUAL'), anual), 'ANUAL');
  assert.equal(cicloDaFatura(v('PRO', 'MENSAL'), anual), 'MENSAL');
  assert.equal(cicloDaFatura(v('PREMIUM', 'MENSAL'), anual), 'MENSAL');
  assert.equal(cicloDaFatura(v('PRO', 'ANUAL'), { ...anual, cicloAssinatura: 'MENSAL' }), 'MENSAL');
});

test('nota fiscal: config e corpo do Asaas', () => {
  const { validarConfig, corpoDaNota } = require('./notaFiscal');
  const agora = new Date('2027-01-05T12:00:00Z');
  const ruim = validarConfig({ ativo: true, iss: 'x' });
  assert.deepEqual(ruim.campos.sort(), ['iss', 'servicoCodigo', 'servicoNome']);
  const { config } = validarConfig({ ativo: true, regime: 'SIMPLES', servicoCodigo: '01.05.01', servicoNome: 'Licenciamento de software', iss: '2,5' }, undefined, agora);
  assert.equal(config.servicoCodigo, '010501');
  assert.equal(config.iss, 2.5);
  assert.equal(config.ativadoEm, agora.toISOString());
  // religar mantem a data de quando ligou
  assert.equal(validarConfig({ ...config }, config, new Date('2027-02-01')).config.ativadoEm, agora.toISOString());
  assert.equal(validarConfig({ ativo: false }).config.ativadoEm, null);
  const corpo = corpoDaNota(config, { cobrancaExternaId: 'pay_1', valor: 119, competencia: '2027-01' }, { plano: 'PRO', cicloAssinatura: 'MENSAL' }, agora);
  assert.equal(corpo.payment, 'pay_1');
  assert.equal(corpo.municipalServiceCode, '010501');
  assert.equal(corpo.effectiveDate, '2027-01-05');
  assert.match(corpo.serviceDescription, /plano Pro|Pro \(mensal\), competência 2027-01/);
  assert.deepEqual(corpo.taxes, { retainIss: false, iss: 2.5, pis: 0, cofins: 0, csll: 0, inss: 0, ir: 0 });
});

test('nota fiscal: MEI, NBS e grupo IBS/CBS da reforma', () => {
  const { validarConfig, corpoDaNota } = require('./notaFiscal');
  const base = { ativo: true, servicoCodigo: '010501', servicoNome: 'Licenciamento de software' };
  // MEI nao destaca imposto nem retem ISS
  assert.deepEqual(validarConfig({ ...base, regime: 'MEI', iss: '2', pis: '0,65' }).campos.sort(), ['iss', 'pis']);
  const mei = validarConfig({ ...base, retemIss: true }).config;
  assert.equal(mei.regime, 'MEI');
  assert.equal(mei.retemIss, false);
  // Simples nao manda PIS, COFINS e CSLL; ISS pode
  assert.deepEqual(validarConfig({ ...base, regime: 'SIMPLES', iss: '2', pis: '0,65', csll: '1' }).campos.sort(), ['csll', 'pis']);
  assert.equal(validarConfig({ ...base, regime: 'SIMPLES', iss: '2' }).config.iss, 2);
  // codigo nacional tem 6 digitos
  assert.deepEqual(validarConfig({ ...base, servicoCodigo: '1.05' }).campos, ['servicoCodigo']);
  // NBS normaliza pro formato do Asaas
  assert.equal(validarConfig({ ...base, nbs: '111032200' }).config.nbs, '1.1103.22.00');
  assert.deepEqual(validarConfig({ ...base, nbs: '1.1103.22' }).campos, ['nbs']);
  // grupo IBS/CBS: os tres juntos, classificacao comeca com o CST
  assert.deepEqual(validarConfig({ ...base, cst: '000' }).campos.sort(), ['classificacaoTributaria', 'indicadorOperacao']);
  assert.deepEqual(validarConfig({ ...base, cst: '000', classificacaoTributaria: '200001', indicadorOperacao: '030101' }).campos, ['classificacaoTributaria']);
  const cheia = validarConfig({ ...base, nbs: '1.1103.22.00', cst: '000', classificacaoTributaria: '000001', indicadorOperacao: '030101' }).config;
  const corpo = corpoDaNota(cheia, { cobrancaExternaId: 'pay_1', valor: 119, competencia: '2027-03' }, { plano: 'PRO' });
  assert.deepEqual(corpo.taxes, {
    retainIss: false, iss: 0, pis: 0, cofins: 0, csll: 0, inss: 0, ir: 0,
    nbsCode: '1.1103.22.00', taxSituationCode: '000', taxClassificationCode: '000001', operationIndicatorCode: '030101',
  });
  // sem o grupo, nada da reforma vai no corpo
  const simples = corpoDaNota(validarConfig(base).config, { cobrancaExternaId: 'pay_1', valor: 119 }, {});
  assert.equal('taxSituationCode' in simples.taxes, false);
  assert.equal('nbsCode' in simples.taxes, false);
});

test('aviso do Asaas: lista os eventos que faltam', () => {
  const { eventosFaltando, EVENTOS } = require('./configAsaas');
  assert.deepEqual(eventosFaltando(EVENTOS), []);
  assert.ok(eventosFaltando(EVENTOS.slice(0, 8)).includes('PAYMENT_CREDIT_CARD_CAPTURE_REFUSED'));
});
