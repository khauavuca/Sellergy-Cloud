// Simulacao da compra da etiqueta com um Melhor Envio FALSO (nada sai da
// maquina, nenhum saldo e gasto): compra, impressao, cancelamento e as travas
// (pedido nao pago, saldo, preco que subiu, clique duplo, queda no meio).
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const stub = (rel, exportsObj) => {
  const file = require.resolve(path.join(__dirname, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports: exportsObj };
};

class ErroFrete extends Error {
  constructor(m, { status = 422, codigo = 'FRETE_ERRO', extra } = {}) { super(m); this.status = status; this.codigo = codigo; if (extra) this.extra = extra; }
}
class ErroMelhorEnvio extends Error {
  constructor(m, { status = 502 } = {}) { super(m); this.status = status; }
}

// ---- Banco falso (so o que a compra usa) ----
const banco = { envio: null, despesas: [], cpf: '52998224725' };
const casaStatus = (w, atual) => {
  if (w.status === undefined && !w.OR) return true;
  const um = (c) => (typeof c.status === 'string' ? c.status === atual.status : Boolean(c.status?.in?.includes(atual.status))) && (!c.atualizadoEm || atual.atualizadoEm < c.atualizadoEm.lt);
  return w.OR ? w.OR.some(um) : um(w);
};
const aplicar = (data) => {
  for (const [k, v] of Object.entries(data)) banco.envio[k] = v && typeof v === 'object' && 'increment' in v ? (banco.envio[k] || 0) + v.increment : v;
  banco.envio.atualizadoEm = new Date();
};
stub('../prisma', {
  envio: {
    findFirst: async () => (banco.envio ? { ...banco.envio } : null),
    updateMany: async ({ where, data }) => { if (!banco.envio || !casaStatus(where, banco.envio)) return { count: 0 }; aplicar(data); return { count: 1 }; },
    update: async ({ data }) => { aplicar(data); return { ...banco.envio }; },
  },
  configuracaoCatalogo: { findUnique: async () => ({ clienteId: 'c1', envioConfig: { remetente: { nome: 'Loja', documento: '11144477735', cep: '74923420' } } }) },
  lead: { findFirst: async () => (banco.cpf ? { cpf: banco.cpf } : null) },
  lancamentoFinanceiro: {
    create: async ({ data }) => { const d = { id: `d${banco.despesas.length + 1}`, ...data }; banco.despesas.push(d); return { id: d.id }; },
    updateMany: async ({ where, data }) => { const d = banco.despesas.find((x) => x.id === where.id); if (d) Object.assign(d, data); return { count: d ? 1 : 0 }; },
  },
});

// ---- Melhor Envio falso ----
const fake = { saldo: 100, custo: 21.72, chamadas: [], falhar: {}, envios: new Map() };
const chamar = (nome, fn) => async (...a) => {
  fake.chamadas.push(nome);
  if (fake.falhar[nome]) { const e = fake.falhar[nome]; if (!e.sempre) delete fake.falhar[nome]; throw e.erro; }
  return fn(...a);
};
stub('../adapters/frete/melhorEnvio', {
  ErroMelhorEnvio,
  saldo: chamar('saldo', async () => fake.saldo),
  adicionarAoCarrinho: chamar('carrinho', async (_t, dados) => {
    if (dados.remetente.documento === dados.destinatario.documento) throw new ErroMelhorEnvio('O CPF do remetente e do destinatário não podem ser iguais', { status: 422 });
    const id = `me-${fake.envios.size + 1}`;
    fake.envios.set(id, { status: 'pending', preco: fake.custo });
    return { id, preco: fake.custo, protocolo: 'ORD-1' };
  }),
  comprar: chamar('comprar', async (_t, id) => {
    const e = fake.envios.get(id);
    if (fake.saldo < e.preco) throw new ErroMelhorEnvio('Saldo insuficiente', { status: 422 });
    fake.saldo = Math.round((fake.saldo - e.preco) * 100) / 100; e.status = 'released';
  }),
  gerar: chamar('gerar', async (_t, id) => { fake.envios.get(id).status = 'generated'; }),
  consultar: chamar('consultar', async (_t, id) => { const e = fake.envios.get(id); return e ? { status: e.status, rastreio: e.status === 'generated' ? 'LGI123456789BR' : null } : null; }),
  baixarPdf: chamar('pdf', async () => Buffer.from('%PDF-1.4 etiqueta de mentira')),
  linkDeImpressao: chamar('link', async () => 'https://melhorenvio.com.br/imprimir/x'),
  podeCancelar: chamar('podeCancelar', async () => true),
  cancelar: chamar('cancelar', async (_t, id) => { const e = fake.envios.get(id); fake.saldo = Math.round((fake.saldo + e.preco) * 100) / 100; e.status = 'canceled'; }),
});
stub('./cotacao', { cotarTransportadoras: async () => ({ valorDeclarado: 129.9, opcoes: [{ servicoId: 34, custo: fake.custo, volumes: [{ pesoKg: 0.3, alturaCm: 6, larguraCm: 18, comprimentoCm: 25 }] }] }) });
stub('./integracao', { ErroFrete, PROVEDOR: 'MELHOR_ENVIO', tokenDoTenant: async () => 't', marcarReconectar: async () => {} });
stub('../pedidos/pedidoService', {});

const { comprarEtiqueta, pdfDaEtiqueta, cancelarEtiqueta } = require('./envioService');

const pedido = (status = 'PAGO') => ({
  id: 'p1', clienteId: 'c1', numero: 21, status, leadId: 'l1', nomeCliente: 'Cliente Teste', telefone: '5562999990000', frete: 21.72,
  itens: [{ variacaoId: 'v1', nome: 'Vestido', quantidade: 1, precoUnitario: 129.9 }],
  enderecoDados: { cep: '01310100', rua: 'Av. Paulista', numero: '1000', bairro: 'Bela Vista', cidade: 'São Paulo', uf: 'SP' },
});
const zerar = ({ saldo = 100, custo = 21.72 } = {}) => {
  banco.envio = { id: 'e1', clienteId: 'c1', pedidoId: 'p1', servicoId: 34, servicoNome: 'Loggi Ponto', transportadora: 'Loggi', valorCobrado: 21.72, custoCotado: 21.72, custoEtiqueta: null, status: 'A_ETIQUETAR', idExterno: null, despesaId: null, impressoes: 0, atualizadoEm: new Date() };
  banco.despesas = []; banco.cpf = '52998224725';
  Object.assign(fake, { saldo, custo, chamadas: [], falhar: {}, envios: new Map() });
};
const falha = async (fn, codigo) => { await assert.rejects(fn, (e) => { assert.equal(e.codigo, codigo, e.message); return true; }); };

test('compra: carrinho, pagamento, geracao, rastreio e despesa no financeiro', async () => {
  zerar();
  const e = await comprarEtiqueta(pedido());
  assert.equal(e.status, 'ETIQUETA_PRONTA');
  assert.equal(e.idExterno, 'me-1');
  assert.equal(e.custoEtiqueta, 21.72);
  assert.equal(e.rastreio, 'LGI123456789BR');
  assert.deepEqual(fake.chamadas, ['saldo', 'carrinho', 'comprar', 'gerar', 'consultar']);
  assert.equal(fake.saldo, 78.28, 'saiu do saldo do lojista uma vez so');
  assert.equal(banco.despesas.length, 1);
  assert.equal(banco.despesas[0].valor, 21.72);
  assert.equal(banco.despesas[0].tipo, 'DESPESA');
  assert.equal(banco.despesas[0].status, 'PAGO');
});

test('imprimir devolve o PDF, conta a impressao e nao compra de novo', async () => {
  zerar();
  await comprarEtiqueta(pedido());
  const r1 = await pdfDaEtiqueta(pedido());
  const r2 = await pdfDaEtiqueta(pedido());
  assert.ok(r1.pdf.toString().startsWith('%PDF'));
  assert.ok(r2.pdf);
  assert.equal(banco.envio.impressoes, 2);
  assert.equal(fake.chamadas.filter((c) => c === 'comprar').length, 1);
  assert.equal(fake.saldo, 78.28);
});

test('sem etiqueta nao imprime', async () => {
  zerar();
  await falha(() => pdfDaEtiqueta(pedido()), 'SEM_ETIQUETA');
});

test('pedido nao pago nao compra etiqueta', async () => {
  zerar();
  await falha(() => comprarEtiqueta(pedido('AGUARDANDO_PAGAMENTO')), 'PEDIDO_NAO_PAGO');
  assert.deepEqual(fake.chamadas, []);
  assert.equal(banco.envio.status, 'A_ETIQUETAR');
});

test('saldo insuficiente barra antes do carrinho e deixa tentar de novo', async () => {
  zerar({ saldo: 0 });
  await falha(() => comprarEtiqueta(pedido()), 'SALDO_INSUFICIENTE');
  assert.ok(!fake.chamadas.includes('carrinho'));
  assert.equal(banco.envio.status, 'ERRO_COMPRA');
  fake.saldo = 50;
  assert.equal((await comprarEtiqueta(pedido())).status, 'ETIQUETA_PRONTA');
});

test('frete que subiu nao e comprado sem o lojista aceitar o valor novo', async () => {
  zerar({ custo: 25 });
  await assert.rejects(() => comprarEtiqueta(pedido()), (e) => { assert.equal(e.codigo, 'PRECO_MUDOU'); assert.equal(e.extra.custoAtual, 25); return true; });
  assert.equal(banco.envio.status, 'A_ETIQUETAR');
  assert.equal(fake.saldo, 100);
  const e = await comprarEtiqueta(pedido(), { custoConfirmado: 25 });
  assert.equal(e.custoEtiqueta, 25);
  assert.equal(fake.saldo, 75);
});

test('cliente sem CPF: nao compra', async () => {
  zerar();
  banco.cpf = null;
  await falha(() => comprarEtiqueta(pedido()), 'SEM_CPF');
  assert.equal(fake.saldo, 100);
});

test('CPF do cliente igual ao da loja: o provedor recusa e a mensagem chega no lojista', async () => {
  zerar();
  banco.cpf = '11144477735';
  await assert.rejects(() => comprarEtiqueta(pedido()), (e) => { assert.equal(e.codigo, 'COMPRA_FALHOU'); assert.match(e.message, /CPF do remetente/); return true; });
  assert.equal(banco.envio.status, 'ERRO_COMPRA');
  assert.equal(fake.saldo, 100);
});

test('clique duplo: a segunda compra e barrada e so sai uma etiqueta', async () => {
  zerar();
  const r = await Promise.allSettled([comprarEtiqueta(pedido()), comprarEtiqueta(pedido())]);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(r.find((x) => x.status === 'rejected').reason.codigo, 'ETIQUETA_EM_ANDAMENTO');
  assert.equal(fake.chamadas.filter((c) => c === 'comprar').length, 1);
  await falha(() => comprarEtiqueta(pedido()), 'ETIQUETA_EM_ANDAMENTO');
  assert.equal(fake.saldo, 78.28);
});

test('queda depois de pagar: a nova tentativa continua o mesmo envio, sem pagar de novo', async () => {
  zerar();
  fake.falhar.gerar = { erro: new ErroMelhorEnvio('Serviço indisponível', { status: 503 }) };
  await falha(() => comprarEtiqueta(pedido()), 'COMPRA_FALHOU');
  assert.equal(banco.envio.status, 'ERRO_COMPRA');
  assert.equal(banco.envio.idExterno, 'me-1', 'o id do envio foi gravado antes de pagar');
  assert.equal(fake.saldo, 78.28);
  const e = await comprarEtiqueta(pedido());
  assert.equal(e.status, 'ETIQUETA_PRONTA');
  assert.equal(e.idExterno, 'me-1');
  assert.equal(fake.chamadas.filter((c) => c === 'carrinho').length, 1);
  assert.equal(fake.chamadas.filter((c) => c === 'comprar').length, 1);
  assert.equal(fake.saldo, 78.28, 'nao pagou duas vezes');
  assert.equal(banco.despesas.length, 1);
});

test('cancelar antes de postar: saldo volta, despesa e cancelada e da pra comprar outra', async () => {
  zerar();
  await comprarEtiqueta(pedido());
  const e = await cancelarEtiqueta(pedido());
  assert.equal(e.status, 'A_ETIQUETAR');
  assert.equal(e.idExterno, null);
  assert.equal(fake.saldo, 100);
  assert.equal(banco.despesas[0].status, 'CANCELADO');
  await falha(() => cancelarEtiqueta(pedido()), 'NAO_CANCELAVEL');
  assert.equal((await comprarEtiqueta(pedido())).idExterno, 'me-2');
  assert.equal(banco.despesas.length, 2);
});
