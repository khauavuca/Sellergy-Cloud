const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const prisma = require('../prisma');
const LOGO = 'data:image/png;base64,' + Buffer.from('fake-png').toString('base64');
const ID = '11111111-2222-3333-4444-555555555555';

prisma.cliente.findUnique = async ({ where }) => {
  if (where.slugPublico === 'fashion' || where.id === ID) return { id: ID, nome: 'Fashion LTDA', brandNome: 'Fashion <Loja>', brandLogo: LOGO };
  return null;
};
prisma.pedido.findUnique = async () => null;

const app = express();
app.use('/og', require('./previaPublica.routes'));

function pedir(caminho) {
  return new Promise((resolve, reject) => {
    const srv = app.listen(0, () => {
      http.get({ port: srv.address().port, path: caminho, headers: { host: 'api.sellergycloud.com' } }, (res) => {
        let corpo = '';
        res.on('data', (d) => { corpo += d; });
        res.on('end', () => { srv.close(); resolve({ status: res.statusCode, headers: res.headers, corpo }); });
      }).on('error', reject);
    });
  });
}

test('loja: Open Graph com o nome e o logo da loja, escapado', async () => {
  process.env.APP_URL_PUBLICA = 'https://sellergycloud.com';
  const r = await pedir('/og/loja/fashion');
  assert.equal(r.status, 200);
  assert.match(r.corpo, /og:title" content="Fashion &lt;Loja&gt;"/);
  assert.match(r.corpo, new RegExp(`og:image" content="https://api.sellergycloud.com/og/logo/${ID}"`));
  assert.match(r.corpo, /url=https:\/\/sellergycloud.com\/loja\/fashion/);
  assert.doesNotMatch(r.corpo, /Sellergy Cloud/);
});

test('link que não acha loja volta pro original', async () => {
  const r = await pedir('/og/pedido/tokenquenaoexiste');
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, 'https://sellergycloud.com/pedido/tokenquenaoexiste');
});

test('tipo desconhecido é 404', async () => {
  assert.equal((await pedir('/og/app/qualquer')).status, 404);
});

test('logo sai do data-URL com o tipo certo', async () => {
  const r = await pedir(`/og/logo/${ID}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'image/png');
  assert.equal(r.corpo, 'fake-png');
});
