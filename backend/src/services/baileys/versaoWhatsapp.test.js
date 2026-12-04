// Versao do WhatsApp Web passada ao Baileys: busca a atual, guarda em cache
// e, se a busca falhar, cai na versao do pacote (undefined = padrao do Baileys).
const test = require('node:test');
const assert = require('node:assert');
const { versaoWhatsappWeb, _limparCacheVersao } = require('./gerenciadorConexao');

test('usa a versao atual e guarda em cache por 6 h', async () => {
  _limparCacheVersao();
  let chamadas = 0;
  const buscar = async () => { chamadas++; return { version: [2, 3000, 1056633114], isLatest: true }; };
  assert.deepEqual(await versaoWhatsappWeb({ agora: 1000, buscar }), [2, 3000, 1056633114]);
  await versaoWhatsappWeb({ agora: 1000 + 60_000, buscar });
  assert.equal(chamadas, 1, 'segunda chamada vem do cache');
  await versaoWhatsappWeb({ agora: 1000 + 7 * 3600_000, buscar });
  assert.equal(chamadas, 2, 'depois de 6 h busca de novo');
});

test('falha ou resposta estranha: cai na versao do pacote', async () => {
  _limparCacheVersao();
  assert.equal(await versaoWhatsappWeb({ buscar: async () => { throw new Error('sem rede'); } }), undefined);
  assert.equal(await versaoWhatsappWeb({ buscar: async () => ({ version: ['x'] }) }), undefined);
});

test('falha depois de ja ter uma versao: mantem a ultima boa', async () => {
  _limparCacheVersao();
  await versaoWhatsappWeb({ agora: 0, buscar: async () => ({ version: [2, 3000, 1] }) });
  const v = await versaoWhatsappWeb({ agora: 7 * 3600_000, buscar: async () => { throw new Error('sem rede'); } });
  assert.deepEqual(v, [2, 3000, 1]);
});
