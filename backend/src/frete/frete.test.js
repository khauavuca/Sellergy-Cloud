// Envio por transportadora: regras puras e travas de seguranca.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');

process.env.MENSAGENS_MASTER_KEY = process.env.MENSAGENS_MASTER_KEY || crypto.randomBytes(32).toString('base64');

const { criarState, conferirState, VALIDADE_MS } = require('./oauthState');
const { normalizarEnvioConfig, normalizarMedidas, montarProdutos, envioPronto, lerIdOpcao, idOpcao } = require('./envioConfig');
const me = require('../adapters/frete/melhorEnvio');

const quem = { clienteId: 'loja-1', usuarioId: 'user-1' };

test('state do OAuth: vale so pro mesmo usuario e loja, por 10 minutos', () => {
  const s = criarState(quem);
  assert.equal(conferirState(s, quem), true);
  assert.equal(conferirState(s, { ...quem, usuarioId: 'user-2' }), false, 'outro usuario');
  assert.equal(conferirState(s, { ...quem, clienteId: 'loja-2' }), false, 'outra loja');
  assert.equal(conferirState(s, { ...quem, agora: Date.now() + VALIDADE_MS + 1000 }), false, 'vencido');
});

test('state do OAuth: adulterado, truncado ou lixo nao passa', () => {
  const s = criarState(quem);
  const [corpo, mac] = s.split('.');
  const forjado = Buffer.from(JSON.stringify({ c: 'loja-1', u: 'user-1', e: Date.now() + 9e9, n: 'x' })).toString('base64url');
  assert.equal(conferirState(`${forjado}.${mac}`, quem), false);
  assert.equal(conferirState(`${corpo}.${mac.slice(0, -2)}aa`, quem), false);
  assert.equal(conferirState(`${corpo}.${mac}.x`, quem), false);
  for (const lixo of [null, undefined, '', 'abc', 123, {}, 'a.b', 'x'.repeat(700)]) assert.equal(conferirState(lixo, quem), false);
});

test('webhook: assinatura HMAC do corpo cru com o secret do app', () => {
  const corpo = Buffer.from('{"event":"order.posted","data":{"id":"x"}}');
  const ok = crypto.createHmac('sha256', 'segredo').update(corpo).digest('base64');
  assert.equal(me.assinaturaValida(corpo, ok, 'segredo'), true);
  assert.equal(me.assinaturaValida(corpo, ok, 'outro'), false);
  assert.equal(me.assinaturaValida(Buffer.from('{"event":"order.delivered"}'), ok, 'segredo'), false, 'corpo trocado');
  assert.equal(me.assinaturaValida(corpo, '', 'segredo'), false);
  assert.equal(me.assinaturaValida(corpo, undefined, 'segredo'), false);
  assert.equal(me.assinaturaValida(corpo, ok, ''), false, 'sem secret nunca valida');
  assert.equal(me.assinaturaValida(undefined, ok, 'segredo'), false, 'sem corpo cru');
});

test('logo e arquivo de etiqueta: so https em host do Melhor Envio (ou S3 pro arquivo)', () => {
  const { logoSegura, urlDeArquivoSegura } = me._internos;
  assert.ok(logoSegura('https://sandbox.melhorenvio.com.br/images/shipping-companies/correios.png'));
  assert.ok(logoSegura('https://melhorenvio.com.br/x.png'));
  for (const ruim of ['http://melhorenvio.com.br/x.png', 'https://melhorenvio.com.br.evil.com/x.png', 'https://evilmelhorenvio.com.br/x.png',
    'https://user:pw@melhorenvio.com.br/x', 'https://melhorenvio.com.br:8443/x', 'javascript:alert(1)', 'file:///etc/passwd', 'http://169.254.169.254/', '', null]) {
    assert.equal(logoSegura(ruim), null, String(ruim));
  }
  assert.ok(urlDeArquivoSegura('https://me-0047-prod.s3.amazonaws.com/pdf/abc.pdf?X-Amz-Signature=1'));
  assert.equal(urlDeArquivoSegura('https://amazonaws.com.evil.com/a.pdf'), null);
  assert.equal(urlDeArquivoSegura('http://me-0047-prod.s3.amazonaws.com/a.pdf'), null);
  assert.equal(urlDeArquivoSegura('http://localhost:5432/'), null);
  assert.ok(urlDeArquivoSegura('https://melhorenvio-prod.s3.sa-east-1.amazonaws.com/a.pdf'));
  for (const fora of ['https://ec2-1-2-3-4.compute-1.amazonaws.com/a.pdf', 'https://abc.execute-api.us-east-1.amazonaws.com/a.pdf', 'https://x.elb.amazonaws.com/a.pdf', 'https://s3.amazonaws.com/bucket/a.pdf', 'https://amazonaws.com/a.pdf']) {
    assert.equal(urlDeArquivoSegura(fora), null, fora);
  }
  const { acharUrl } = me._internos;
  assert.equal(acharUrl({ url: 'https://a.s3.amazonaws.com/x.pdf' }, 'pdf'), 'https://a.s3.amazonaws.com/x.pdf');
  assert.equal(acharUrl({ qualquer: 'https://evil.example/x.pdf' }, 'pdf'), null, 'campo desconhecido nao vale');
});

test('cotacao: le preco e prazo customizados, ignora servico com erro ou sem pacote', () => {
  const { lerCotacao } = me._internos;
  const base = {
    id: 1, name: 'PAC', price: '37.79', custom_price: '35.00', delivery_time: 9, custom_delivery_time: 10,
    packages: [{ dimensions: { height: 2, width: 11, length: 16 }, weight: '0.10' }],
    company: { id: 1, name: 'Correios', picture: 'https://melhorenvio.com.br/images/shipping-companies/correios.png' },
  };
  const o = lerCotacao(base);
  assert.equal(o.preco, 35);
  assert.equal(o.prazoDias, 10);
  assert.deepEqual(o.volumes, [{ pesoKg: 0.1, alturaCm: 2, larguraCm: 11, comprimentoCm: 16 }]);
  assert.equal(lerCotacao({ ...base, error: 'Serviço indisponível para o trecho.' }), null);
  assert.equal(lerCotacao({ ...base, packages: [] }), null);
  assert.equal(lerCotacao({ ...base, price: '0', custom_price: null }), null);
  assert.equal(lerCotacao({ ...base, company: { ...base.company, picture: 'https://evil.com/x.png' } }).logo, null);
});

test('erro do provedor: mensagem curta, sem repassar o corpo', () => {
  const { mensagemDoErro } = me._internos;
  assert.equal(mensagemDoErro({ message: 'The given data was invalid.', errors: { 'to.postal_code': ['CEP inválido.'] } }, 422), 'CEP inválido.');
  assert.equal(mensagemDoErro({ error: { volumes: [['Peso do pacote 1 não informado']] } }, 422), 'Peso do pacote 1 não informado');
  assert.equal(mensagemDoErro(null, 500), 'Melhor Envio respondeu 500.');
  assert.ok(mensagemDoErro({ message: 'x'.repeat(5000) }, 400).length <= 240);
});

const remetente = { nome: 'Loja Bella', documento: '529.982.247-25', telefone: '(11) 91234-5678', cep: '01310-100', rua: 'Av. Paulista', numero: '1000', bairro: 'Bela Vista', cidade: 'São Paulo', uf: 'sp' };

test('opcoes da loja: valida remetente, servicos e pacote padrao', () => {
  const r = normalizarEnvioConfig({ servicos: [1, '2', 2, -3, 'x'], pacotePadrao: { pesoGramas: '300', alturaCm: '4', larguraCm: '12,5', comprimentoCm: 17 }, diasPostagem: '2', remetente });
  assert.deepEqual(r.config.servicos, [1, 2]);
  assert.deepEqual(r.config.pacotePadrao, { pesoGramas: 300, alturaCm: 4, larguraCm: 12.5, comprimentoCm: 17 });
  assert.equal(r.config.remetente.documento, '52998224725');
  assert.equal(r.config.remetente.cep, '01310100');
  assert.equal(r.config.remetente.uf, 'SP');
  assert.equal(envioPronto(r.config), true);
  assert.ok(normalizarEnvioConfig({ servicos: [1], remetente: { ...remetente, documento: '111.111.111-11' } }).erro, 'CPF invalido');
  assert.ok(normalizarEnvioConfig({ servicos: [1], remetente: { ...remetente, cep: '123' } }).erro);
  assert.ok(normalizarEnvioConfig({ servicos: [1] }).erro, 'servico ligado exige remetente');
  assert.ok(normalizarEnvioConfig({ servicos: [], pacotePadrao: { pesoGramas: -1 } }).erro);
  // Com transportadora ligada, o pacote padrao e obrigatorio (senao produto sem medidas fica sem frete).
  const semPacote = normalizarEnvioConfig({ servicos: [1], remetente });
  assert.equal(semPacote.campo, 'pacotePadrao');
  assert.ok(normalizarEnvioConfig({ servicos: [1], remetente, pacotePadrao: { pesoGramas: 300, alturaCm: 4 } }).erro, 'pacote pela metade');
  assert.equal(envioPronto({ servicos: [1], remetente: { cep: '01310100' }, pacotePadrao: { pesoGramas: null } }), false, 'loja antiga sem pacote nao oferece envio');
  assert.equal(envioPronto(normalizarEnvioConfig({ servicos: [] }).config), false);
});

test('medidas do produto: vazio vira null, absurdo e recusado', () => {
  assert.deepEqual(normalizarMedidas({ pesoGramas: '', alturaCm: null }).dados, { pesoGramas: null, alturaCm: null, larguraCm: null, comprimentoCm: null });
  assert.ok(normalizarMedidas({ pesoGramas: 0 }).erro);
  assert.ok(normalizarMedidas({ pesoGramas: 500000 }).erro);
  assert.ok(normalizarMedidas({ alturaCm: 'abc' }).erro);
});

test('pacote: usa o do produto, completa com o padrao, recusa quando falta', () => {
  const variacoes = new Map([
    ['a', { preco: 50, pesoGramas: 400, alturaCm: 5, larguraCm: 20, comprimentoCm: 30 }],
    ['b', { preco: 20, pesoGramas: null, alturaCm: null, larguraCm: null, comprimentoCm: null }],
  ]);
  const padrao = { pacotePadrao: { pesoGramas: 300, alturaCm: 4, larguraCm: 12, comprimentoCm: 17 } };
  const so = montarProdutos([{ variacaoId: 'a', quantidade: 2 }], variacoes, {});
  assert.equal(so.estimado, false);
  assert.deepEqual(so.produtos[0], { id: 'a', quantidade: 2, pesoKg: 0.4, alturaCm: 5, larguraCm: 20, comprimentoCm: 30, valor: 50 });
  const misto = montarProdutos([{ variacaoId: 'a', quantidade: 1 }, { variacaoId: 'b', quantidade: 1 }], variacoes, padrao);
  assert.equal(misto.estimado, true);
  assert.equal(misto.produtos[1].pesoKg, 0.3);
  assert.equal(montarProdutos([{ variacaoId: 'b', quantidade: 1 }], variacoes, {}).codigo, 'SEM_MEDIDAS');
  assert.equal(montarProdutos([{ variacaoId: 'zzz', quantidade: 1 }], variacoes, padrao).codigo, 'PRODUTO_INDISPONIVEL');
});

test('chave do aplicativo: a do CRM vale no lugar da do servidor; incompleta nao vale', () => {
  const { montar } = require('./ambiente')._internos;
  const env = { MELHOR_ENVIO_CLIENT_ID: '111', MELHOR_ENVIO_CLIENT_SECRET: 'env-secret', MELHOR_ENVIO_SANDBOX: 'true', MELHOR_ENVIO_CONTATO: 'a@b.com', APP_URL_PUBLICA: 'https://app.exemplo.com/' };
  const soEnv = montar(null, env);
  assert.deepEqual([soEnv.clientId, soEnv.origem, soEnv.sandbox, soEnv.configurado], ['111', 'servidor', true, true]);
  assert.equal(soEnv.redirectUri, 'https://app.exemplo.com/app/pedidos/melhor-envio');
  const crm = montar({ clientId: ' 222 ', clientSecret: 'crm-secret', sandbox: 'false', contato: '' }, env);
  assert.deepEqual([crm.clientId, crm.clientSecret, crm.origem, crm.sandbox], ['222', 'crm-secret', 'crm', false]);
  assert.equal(crm.baseUrl, 'https://melhorenvio.com.br');
  assert.match(crm.userAgent, /a@b\.com/, 'contato vazio no CRM usa o do servidor');
  assert.equal(montar({ clientId: '222' }, env).origem, 'servidor', 'CRM sem secret nao mistura com o do servidor');
  const nada = montar(null, {});
  assert.deepEqual([nada.configurado, nada.origem], [false, null]);
});

test('servico que exige agencia de postagem nao e oferecido', () => {
  const { exigeAgencia } = me._internos;
  assert.equal(exigeAgencia({ id: 1, requirements: ['names', 'addresses', 'documents'] }), false, 'PAC');
  assert.equal(exigeAgencia({ id: 3, requirements: ['names', 'phones', 'addresses', 'documents', 'invoice'] }), false, 'Jadlog');
  assert.equal(exigeAgencia({ id: 12, requirements: ['names'] }), true, 'LATAM eFacil (lista fixa)');
  assert.equal(exigeAgencia({ id: 35, requirements: null }), true, 'Total Express (lista fixa)');
  assert.equal(exigeAgencia({ id: 99, requirements: { rules: { 'options.agency_id': ['required'] } } }), true, 'regra declarada pela API');
  assert.equal(exigeAgencia({ id: 98, requirements: { rules: { 'options.agency_id': ['nullable'] } } }), false);
  assert.equal(exigeAgencia({ id: 36, requirements: null }), false);
  assert.equal(exigeAgencia(null), false);
});

test('id da opcao do checkout: so "ME:<numero>"', () => {
  assert.equal(lerIdOpcao(idOpcao(17)), 17);
  for (const x of ['PROPRIA', 'ME:', 'ME:abc', 'ME:1; DROP', '1', null, undefined, 'ME:1234567']) assert.equal(lerIdOpcao(x), null);
});
