// Chave de repeticao da cobranca: a mesma tentativa do navegador (clique
// duplo, reenvio da rede, timeout seguido de nova tentativa) devolve a mesma
// cobranca e fala com o provedor UMA vez. Sem banco e sem rede.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const stub = (rel, exportsObj) => {
  const file = require.resolve(path.join(__dirname, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports: exportsObj };
};

const estado = { cobrancas: [], chamadasPsp: 0, falharPsp: false, demoraPsp: 0, seq: 0 };

const casa = (c, where) => Object.entries(where).every(([k, v]) => c[k] === v);

const prismaFake = {
  configuracaoPagamento: { findUnique: async () => ({ ativo: true, provedor: 'MERCADO_PAGO', credencialId: 'cred-1' }) },
  lead: { findFirst: async () => null, update: async () => ({}) },
  cobranca: {
    create: async ({ data }) => {
      // Mesmo indice unico do banco: (clienteId, chaveRepeticao), nulos convivem.
      if (data.chaveRepeticao && estado.cobrancas.some((c) => c.clienteId === data.clienteId && c.chaveRepeticao === data.chaveRepeticao)) {
        throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
      }
      estado.seq += 1;
      const c = { id: `cob-${estado.seq}`, provedorCobrancaId: null, qrCode: null, linkUrl: null, chaveRepeticao: null, criadoEm: new Date(), ...data };
      estado.cobrancas.push(c);
      return { ...c };
    },
    update: async ({ where, data }) => { const c = estado.cobrancas.find((x) => x.id === where.id); Object.assign(c, data); return { ...c }; },
    updateMany: async ({ where, data }) => {
      const lista = estado.cobrancas.filter((c) => casa(c, where));
      lista.forEach((c) => Object.assign(c, data));
      return { count: lista.length };
    },
    findFirst: async ({ where }) => { const c = estado.cobrancas.find((x) => casa(x, where)); return c ? { ...c } : null; },
  },
};

const pspFake = {
  modo: 'fixture',
  criarCobrancaPix: async ({ refExterna }) => {
    estado.chamadasPsp += 1;
    if (estado.demoraPsp) await new Promise((ok) => { setTimeout(ok, estado.demoraPsp); });
    if (estado.falharPsp) throw Object.assign(new Error('PSP fora do ar'), { status: 502 });
    return { provedorCobrancaId: `psp-${refExterna}`, status: 'PENDENTE', qrCode: `000201PIX-${refExterna}`, qrCodeBase64: 'AAAA' };
  },
  criarLink: async ({ refExterna }) => {
    estado.chamadasPsp += 1;
    return { provedorCobrancaId: `psp-${refExterna}`, status: 'PENDENTE', linkUrl: `https://pagar.exemplo/${refExterna}` };
  },
};

stub('../prisma', prismaFake);
stub('../credenciais', { carregarCredencialDecifrada: async () => ({ dados: {} }) });
stub('../adapters/pagamento', { criarProvedor: () => pspFake });

const { criarCobranca, cobrancaDaChave } = require('./pagamentoService');
const { umaPorVez, lerChaveRepeticao } = require('../utils/chaveRepeticao');

function zerar() {
  estado.cobrancas = []; estado.chamadasPsp = 0; estado.falharPsp = false; estado.demoraPsp = 0;
}

const CHAVE = 'tentativa-0001-abcdef';
const pedir = (extra = {}) => criarCobranca({ clienteId: 'cli-1', origem: 'AVULSA', valor: 25.5, metodo: 'PIX', chaveRepeticao: CHAVE, ...extra });

test('mesma chave de novo (timeout e nova tentativa): devolve a mesma cobranca, provedor chamado uma vez', async () => {
  zerar();
  const a = await pedir();
  const b = await pedir();
  assert.equal(estado.chamadasPsp, 1);
  assert.equal(estado.cobrancas.length, 1);
  assert.equal(b.id, a.id);
  assert.equal(b.qrCode, a.qrCode);
  assert.equal(a.repetida, undefined);
  assert.equal(b.repetida, true);
  assert.match(b.qrCodeBase64, /^data:image\/png;base64,/, 'a imagem do QR e refeita pro reenvio');
});

test('clique duplo (duas chamadas ao mesmo tempo): uma cobranca so no provedor', async () => {
  zerar();
  estado.demoraPsp = 60;
  const [a, b, c] = await Promise.all([pedir(), pedir(), pedir()]);
  assert.equal(estado.chamadasPsp, 1);
  assert.equal(estado.cobrancas.length, 1);
  assert.equal(a.id, b.id);
  assert.equal(b.id, c.id);
  assert.ok(a.qrCode && b.qrCode && c.qrCode);
});

test('chaves diferentes sao tentativas diferentes', async () => {
  zerar();
  const a = await pedir();
  const b = await pedir({ chaveRepeticao: 'tentativa-0002-abcdef' });
  assert.notEqual(a.id, b.id);
  assert.equal(estado.chamadasPsp, 2);
});

test('sem chave continua como antes: cada chamada cria a sua', async () => {
  zerar();
  await pedir({ chaveRepeticao: null });
  await pedir({ chaveRepeticao: null });
  assert.equal(estado.cobrancas.length, 2);
  assert.equal(estado.chamadasPsp, 2);
});

test('a chave vale dentro do negocio: outro negocio com a mesma chave cria a dele', async () => {
  zerar();
  const a = await pedir();
  const b = await pedir({ clienteId: 'cli-2' });
  assert.notEqual(a.id, b.id);
  assert.equal(b.clienteId, 'cli-2');
  assert.equal(estado.chamadasPsp, 2);
});

test('provedor recusou: a chave e solta e a mesma tentativa pode tentar de novo', async () => {
  zerar();
  estado.falharPsp = true;
  await assert.rejects(pedir(), /PSP fora do ar/);
  assert.equal(estado.cobrancas[0].status, 'CANCELADO');
  assert.equal(estado.cobrancas[0].chaveRepeticao, null);
  estado.falharPsp = false;
  const b = await pedir();
  assert.equal(b.status, 'PENDENTE');
  assert.equal(estado.chamadasPsp, 2);
  assert.equal(estado.cobrancas.filter((c) => c.status === 'PENDENTE').length, 1);
});

test('mesma chave com outro valor ou metodo e recusada (nao devolve a cobranca errada)', async () => {
  zerar();
  await pedir();
  await assert.rejects(pedir({ valor: 99 }), (e) => e.status === 409 && e.codigo === 'CHAVE_REPETIDA');
  await assert.rejects(pedir({ metodo: 'LINK' }), (e) => e.status === 409 && e.codigo === 'CHAVE_REPETIDA');
  assert.equal(estado.chamadasPsp, 1);
  assert.equal(estado.cobrancas.length, 1);
});

test('primeira chamada ainda no provedor e demorando: a segunda recebe 409 e nao cria outra', async () => {
  zerar();
  estado.cobrancas.push({ id: 'cob-presa', clienteId: 'cli-1', chaveRepeticao: CHAVE, valor: 25.5, metodo: 'PIX', status: 'PENDENTE', provedorCobrancaId: null, criadoEm: new Date() });
  await assert.rejects(
    cobrancaDaChave({ clienteId: 'cli-1', chaveRepeticao: CHAVE, valor: 25.5, metodo: 'PIX', esperaMs: 40, passoMs: 10 }),
    (e) => e.status === 409 && e.codigo === 'EM_ANDAMENTO',
  );
  assert.equal(estado.cobrancas.length, 1);
  assert.equal(estado.chamadasPsp, 0);
});

test('cobranca abandonada (o servidor caiu no meio) solta a chave depois de 2 min', async () => {
  zerar();
  estado.cobrancas.push({ id: 'cob-velha', clienteId: 'cli-1', chaveRepeticao: CHAVE, valor: 25.5, metodo: 'PIX', status: 'PENDENTE', provedorCobrancaId: null, criadoEm: new Date(Date.now() - 3 * 60 * 1000) });
  const nova = await pedir();
  assert.notEqual(nova.id, 'cob-velha');
  assert.equal(estado.cobrancas.find((c) => c.id === 'cob-velha').status, 'CANCELADO');
  assert.equal(estado.chamadasPsp, 1);
});

test('link de pagamento tambem respeita a chave', async () => {
  zerar();
  const a = await pedir({ metodo: 'LINK' });
  const b = await pedir({ metodo: 'LINK' });
  assert.equal(a.id, b.id);
  assert.ok(b.linkUrl);
  assert.equal(estado.chamadasPsp, 1);
});

test('umaPorVez: chamadas simultaneas dividem a execucao; a seguinte roda de novo; erro nao trava', async () => {
  let rodou = 0;
  const lenta = async () => { rodou += 1; await new Promise((ok) => { setTimeout(ok, 20); }); return rodou; };
  const [a, b] = await Promise.all([umaPorVez('k', lenta), umaPorVez('k', lenta)]);
  assert.equal(rodou, 1);
  assert.equal(a, b);
  await umaPorVez('k', lenta);
  assert.equal(rodou, 2);
  await Promise.all([umaPorVez('a', lenta), umaPorVez('b', lenta)]);
  assert.equal(rodou, 4, 'chaves diferentes nao se misturam');
  await assert.rejects(umaPorVez('erro', async () => { throw new Error('falhou'); }), /falhou/);
  assert.equal(await umaPorVez('erro', async () => 'ok'), 'ok');
});

test('lerChaveRepeticao: cabecalho ou corpo, so no formato aceito', () => {
  const req = (h, b) => ({ get: (k) => (k === 'Idempotency-Key' ? h : undefined), body: b || {} });
  assert.equal(lerChaveRepeticao(req('3f2b1c9e-1111-4222-8333-abcdefabcdef')), '3f2b1c9e-1111-4222-8333-abcdefabcdef');
  assert.equal(lerChaveRepeticao(req(undefined, { chaveRepeticao: 'k_12345678' })), 'k_12345678');
  assert.equal(lerChaveRepeticao(req('curta')), null);
  assert.equal(lerChaveRepeticao(req('tem espaco aqui')), null);
  assert.equal(lerChaveRepeticao(req(undefined)), null);
});
