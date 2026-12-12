// Assistente fiscal de ponta a ponta (conta da Sellergy / revenda Focus NFe):
// Empresa -> Certificado -> Configuracao -> Nota de teste -> Ativar, passando
// pelas rotas de verdade, com o banco em memoria e a Focus simulada no fetch.
// FISCAL_LIVE=true: o codigo segue o caminho real (cadastro da empresa com o
// A1, token de homologacao na nota de teste, token de producao depois).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const express = require('express');

process.env.FISCAL_LIVE = 'true';

// ---- cofre: guarda o payload em JSON (sem chave de cifra no teste) ---------
function stubModulo(relativo, exportsFalsos) {
  const caminho = require.resolve(path.join(__dirname, relativo));
  require.cache[caminho] = { id: caminho, filename: caminho, loaded: true, exports: exportsFalsos };
}
stubModulo('../cripto/cofreCredenciais', {
  cifrarPayload: (_ctx, payload) => ({ conteudoCifrado: JSON.stringify(payload), iv: 'iv', tag: 'tag', versaoChave: 1 }),
  decifrarPayload: (_ctx, c) => JSON.parse(c.dadosCifrados),
});

// ---- banco em memoria -----------------------------------------------------
const prisma = require('../prisma');
const CLIENTE = 'cli-fluxo-1';
const db = { config: null, credenciais: [] };
const pegar = (obj, select) => (obj && select ? Object.fromEntries(Object.keys(select).map((k) => [k, obj[k] ?? null])) : obj);

prisma.cliente.findUnique = async () => ({ id: CLIENTE, segmento: 'HIBRIDO', nome: 'Studio Teste', cpfCnpj: null, homologacaoFiscal: true });
prisma.configuracaoFiscal.findUnique = async ({ select } = {}) => pegar(db.config, select);
prisma.configuracaoFiscal.upsert = async ({ create, update }) => {
  db.config = db.config ? { ...db.config, ...update } : { ...create };
  return db.config;
};
prisma.configuracaoFiscal.update = async ({ data }) => { db.config = { ...db.config, ...data }; return db.config; };

const casa = (c, where) => Object.entries(where || {}).every(([k, v]) => {
  if (v && typeof v === 'object' && Array.isArray(v.in)) return v.in.includes(c[k]);
  if (k === 'OR') return true;
  return c[k] === v;
});
prisma.credencial.findMany = async ({ where, select } = {}) => db.credenciais.filter((c) => casa(c, where)).map((c) => pegar(c, select));
prisma.credencial.findFirst = async ({ where, select } = {}) => {
  if (where?.clienteId === null) return db.credenciais.find((c) => c.clienteId === null && c.tipo === where.tipo) || null;
  return pegar(db.credenciais.find((c) => casa(c, where)) || null, select);
};
prisma.credencial.findUnique = async ({ where }) => db.credenciais.find((c) => c.id === where.id) || null;
prisma.credencial.create = async ({ data }) => {
  const c = { id: `cred-${db.credenciais.length + 1}`, criadoEm: new Date(), ...data };
  db.credenciais.push(c);
  return { id: c.id };
};
prisma.credencial.update = async ({ where, data }) => {
  const c = db.credenciais.find((x) => x.id === where.id);
  Object.assign(c, data);
  return { id: c.id };
};

// Chave de revenda da Sellergy (credencial de plataforma).
db.credenciais.push({
  id: 'plat-focus', clienteId: null, tipo: 'FOCUS_NFE_KEY', nome: 'Focus NFe (revenda)', descricao: null, criadoEm: new Date(0),
  dadosCifrados: JSON.stringify({ token: 'token-master' }),
});

// ---- Focus simulada --------------------------------------------------------
const chamadas = [];
const basic = (h) => Buffer.from(String(h?.Authorization || '').replace('Basic ', ''), 'base64').toString().replace(/:$/, '');
let respostaNota = () => ({ status: 'autorizado', numero: '101' });
const fetchReal = global.fetch;
global.fetch = async (url, opcoes = {}) => {
  const u = new URL(url);
  if (u.hostname === '127.0.0.1') return fetchReal(url, opcoes); // o proprio app do teste
  const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
  chamadas.push({ metodo: opcoes.method || 'GET', host: u.host, caminho: u.pathname, token: basic(opcoes.headers), corpo });
  const json = (status, j) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });
  if (u.host === 'servicodados.ibge.gov.br') {
    return json(200, [{ id: 5208707, nome: 'Goiânia' }, { id: 5201405, nome: 'Aparecida de Goiânia' }]);
  }
  if (u.host === 'api.focusnfe.com.br' && u.pathname === '/v2/empresas' && opcoes.method === 'POST') {
    return json(201, { id: 9001, cnpj: corpo.cnpj, token_producao: 'tok-prod-empresa', token_homologacao: 'tok-homolog-empresa' });
  }
  if (u.host === 'api.focusnfe.com.br' && u.pathname === '/v2/empresas/9001' && opcoes.method === 'PUT') {
    return json(200, { id: 9001, cnpj: corpo.cnpj });
  }
  if (u.host === 'api.focusnfe.com.br' && u.pathname === '/v2/empresas/9001') {
    return json(200, { id: 9001, token_producao: 'tok-prod-empresa', token_homologacao: 'tok-homolog-empresa' });
  }
  if (u.host === 'homologacao.focusnfe.com.br' && /^\/v2\/(nfse|nfce)/.test(u.pathname)) {
    return json(opcoes.method === 'POST' ? 202 : 200, { ref: u.searchParams.get('ref') || u.pathname.split('/').pop(), ...respostaNota(u.pathname) });
  }
  return json(404, { mensagem: `rota nao simulada ${u.host}${u.pathname}` });
};

// ---- app com as rotas de verdade ------------------------------------------
const rotas = require('./assistente.routes');
let base; let servidor;
test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.usuario = { id: 'u1', clienteId: CLIENTE, perfil: 'ADMIN' }; next(); });
  app.use('/fiscal/assistente', rotas);
  await new Promise((ok) => { servidor = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${servidor.address().port}/fiscal/assistente`;
});
test.after(() => servidor?.close());

const PFX = fs.readFileSync(path.join(__dirname, 'fixtures', 'certificado-teste.pfx')); // CN ...:11222333000181, senha "senha123"
const EMPRESA = {
  cnpj: '11.222.333/0001-81', razaoSocial: 'LUMI ESTETICA LTDA', nomeFantasia: 'Lumi', regime: 'Simples Nacional',
  inscricaoMunicipal: '123456', inscricao: '109876543', cep: '74000-000', logradouro: 'Rua Teste', numero: '100',
  bairro: 'Centro', municipio: 'goiania', uf: 'GO',
};
const put = (p, corpo) => fetch(`${base}${p}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
const enviarPfx = (buffer, senha, nome = 'empresa.pfx') => {
  const form = new FormData();
  form.append('certificado', new Blob([buffer]), nome);
  form.append('senha', senha);
  return fetch(`${base}/certificado`, { method: 'POST', body: form });
};
const focus = () => chamadas.filter((c) => c.host.includes('focusnfe'));

test('cenario feliz: empresa -> certificado -> configuracao -> nota de teste -> ativar', async () => {
  // Comeco: tudo faltando, emissor e a conta da Sellergy.
  let r = await fetch(base);
  let e = await r.json();
  assert.equal(r.status, 200);
  assert.equal(e.emissorModo, 'SELLERGY');
  assert.deepEqual(e.tipos, ['NFSE', 'NFCE']);
  assert.ok(e.pendencias.empresa.length > 0);
  assert.equal(e.pendencias.prontoParaTeste, false);

  // 1) Empresa: salva so no banco (a empresa ainda nao existe na Focus).
  r = await put('/empresa', EMPRESA);
  e = await r.json();
  assert.equal(r.status, 200, JSON.stringify(e));
  assert.deepEqual(e.pendencias.empresa, []);
  assert.equal(focus().length, 0, 'passo 1 nao chama a Focus antes do certificado');
  assert.equal(db.config.municipio, 'Goiânia', 'cidade fica com a grafia do IBGE');
  assert.equal(db.config.tributacao.codigoMunicipio, '5208707');
  assert.equal(db.config.ambiente, 'HOMOLOGACAO');
  assert.equal(db.config.ativo, false);

  // 2) Certificado: cadastra a empresa na conta da Sellergy com o A1.
  r = await enviarPfx(PFX, 'senha123');
  e = await r.json();
  assert.equal(r.status, 200, JSON.stringify(e));
  assert.equal(e.envioSimulado, false);
  assert.deepEqual(e.pendencias.certificado, []);
  assert.equal(e.certificado.titular, 'LUMI ESTETICA LTDA');
  const cadastro = focus().find((c) => c.caminho === '/v2/empresas' && c.metodo === 'POST');
  assert.ok(cadastro, 'cadastrou a empresa na Focus');
  assert.equal(cadastro.token, 'token-master');
  assert.equal(cadastro.corpo.cnpj, '11222333000181');
  assert.equal(cadastro.corpo.habilita_nfse, true);
  assert.equal(cadastro.corpo.habilita_nfce, true);
  assert.equal(cadastro.corpo.senha_certificado, 'senha123');
  assert.ok(cadastro.corpo.arquivo_certificado_base64);
  assert.equal(db.config.certificadoRef, 'FOCUS_NFE:empresa:11222333000181');
  const cred = db.credenciais.find((c) => c.clienteId === CLIENTE);
  assert.deepEqual(JSON.parse(cred.dadosCifrados), {
    token: 'tok-prod-empresa', tokenHomologacao: 'tok-homolog-empresa', empresaId: '9001', cnpj: '11222333000181',
  });
  assert.ok(!JSON.stringify(db.config).includes('senha123'), 'a senha do certificado nao fica no banco');

  // 3) Configuracao: CSC vai pro cadastro da empresa na Focus (PUT).
  r = await put('/configuracao', {
    serie: '1', proximoNumero: '1', csc: 'ABCDEF1234567890XYZ', cscId: '1', emitirAutomatico: true,
    itemListaServico: '6.02', aliquotaIss: '2', ncmPadrao: '3304.99.90',
  });
  e = await r.json();
  assert.equal(r.status, 200, JSON.stringify(e));
  assert.deepEqual(e.pendencias.configuracao, []);
  assert.deepEqual(db.config.tributacao, {
    codigoMunicipio: '5208707', itemListaServico: '06.02', aliquotaIss: 2, ncmPadrao: '33049990', cfopPadrao: '5102',
  });
  assert.equal(e.config.csc, '••••0XYZ', 'o CSC volta mascarado');
  const atualiza = focus().find((c) => c.caminho === '/v2/empresas/9001' && c.metodo === 'PUT');
  assert.equal(atualiza.corpo.csc_nfce_producao, 'ABCDEF1234567890XYZ');
  assert.equal(atualiza.corpo.id_token_nfce_producao, 1);
  assert.equal(e.pendencias.prontoParaTeste, true);

  // 4) Nota de teste: homologacao, com o token de homologacao da empresa.
  r = await fetch(`${base}/teste`, { method: 'POST' });
  e = await r.json();
  assert.equal(r.status, 200, JSON.stringify(e));
  assert.equal(e.simulado, false);
  assert.equal(e.ok, true, JSON.stringify(e.resultados));
  assert.deepEqual(e.resultados.map((x) => [x.tipo, x.status]), [['NFSE', 'EMITIDA'], ['NFCE', 'EMITIDA']]);
  const notas = focus().filter((c) => /^\/v2\/(nfse|nfce)/.test(c.caminho));
  assert.ok(notas.length >= 2);
  assert.ok(notas.every((c) => c.host === 'homologacao.focusnfe.com.br' && c.token === 'tok-homolog-empresa'));
  const nfse = notas.find((c) => c.caminho === '/v2/nfse' && c.metodo === 'POST');
  const nfce = notas.find((c) => c.caminho === '/v2/nfce' && c.metodo === 'POST');
  assert.equal(nfse.corpo.prestador.codigo_municipio, '5208707');
  assert.equal(nfse.corpo.servico.item_lista_servico, '06.02');
  assert.equal(nfce.corpo.items[0].codigo_ncm, '33049990');
  assert.equal(nfce.corpo.items[0].cfop, '5102');

  // 5) Ativar: passa pra producao.
  r = await fetch(`${base}/ativar`, { method: 'POST' });
  e = await r.json();
  assert.equal(r.status, 200, JSON.stringify(e));
  assert.equal(e.ativo, true);
  assert.equal(db.config.ambiente, 'PRODUCAO');
});

test('nota de teste recusada pela prefeitura: mostra o motivo e nao libera o Ativar', async () => {
  respostaNota = (p) => (p.includes('nfse') ? { status: 'erro_autorizacao', mensagem_sefaz: 'Inscricao municipal nao cadastrada' } : { status: 'autorizado', numero: '7' });
  const r = await fetch(`${base}/teste`, { method: 'POST' });
  const e = await r.json();
  respostaNota = () => ({ status: 'autorizado', numero: '101' });
  assert.equal(r.status, 200);
  assert.equal(e.ok, false);
  const nfse = e.resultados.find((x) => x.tipo === 'NFSE');
  assert.equal(nfse.status, 'ERRO');
  assert.match(nfse.mensagem, /Inscricao municipal/);
});

test('excecoes do certificado: cada caso com mensagem clara', async () => {
  let r = await enviarPfx(PFX, 'errada');
  assert.equal(r.status, 422);
  assert.equal((await r.json()).erro, 'Senha do certificado incorreta.');

  r = await enviarPfx(Buffer.from('nao sou certificado'), 'senha123');
  assert.equal(r.status, 422);
  assert.equal((await r.json()).erro, 'Esse arquivo não é um certificado .pfx.');

  r = await enviarPfx(PFX, 'senha123', 'certificado.txt');
  assert.equal(r.status, 422);
  assert.match((await r.json()).erro, /arquivo \.pfx/);

  // Empresa com outro CNPJ: o certificado (11222333000181) nao bate.
  const antes = db.config.cnpj;
  db.config.cnpj = '11444777000161';
  r = await enviarPfx(PFX, 'senha123');
  db.config.cnpj = antes;
  assert.equal(r.status, 422);
  assert.equal((await r.json()).codigo, 'CERTIFICADO_OUTRO_CNPJ');
});

test('excecoes do passo Empresa: mensagem por campo e cidade que nao existe', async () => {
  let r = await put('/empresa', { ...EMPRESA, cnpj: '11.111.111/1111-11', bairro: '', inscricaoMunicipal: '' });
  let e = await r.json();
  assert.equal(r.status, 422);
  assert.deepEqual(e.campos.sort(), ['bairro', 'cnpj', 'inscricaoMunicipal']);
  assert.equal(e.mensagens.cnpj, 'CNPJ inválido. Confira os 14 números do cartão CNPJ.');
  assert.equal(e.mensagens.bairro, 'Digite o bairro.');
  assert.match(e.erro, /3 campos/);

  r = await put('/empresa', { ...EMPRESA, municipio: 'Cidade Inventada' });
  e = await r.json();
  assert.equal(r.status, 422);
  assert.deepEqual(e.campos, ['municipio']);
  assert.match(e.mensagens.municipio, /Não achamos "Cidade Inventada" em GO/);
});

test('excecoes do passo Configuracao: codigo do servico, NCM e CSC', async () => {
  const r = await put('/configuracao', { serie: '0', proximoNumero: '', csc: 'curto', cscId: '', itemListaServico: 'abc', ncmPadrao: '123' });
  const e = await r.json();
  assert.equal(r.status, 422);
  for (const c of ['serie', 'proximoNumero', 'cscId', 'itemListaServico', 'ncmPadrao']) assert.ok(e.campos.includes(c), c);
  assert.match(e.mensagens.itemListaServico, /00\.00/);
  assert.match(e.mensagens.ncmPadrao, /8 números/);
});
