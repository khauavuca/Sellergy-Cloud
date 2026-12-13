// Prévia dos links públicos quando quem abre é um robô de prévia (WhatsApp,
// Instagram/Facebook, Telegram...). O site é um SPA estático: o index.html
// tem o título e o logo do Sellergy pra todo link. O .htaccess do front manda
// esses robôs (pelo User-Agent) pra cá; aqui sai uma página só com as tags
// Open Graph da loja dona do link. Gente de verdade nunca passa por aqui, e
// se passar, a página manda pro link original.
//
//   GET /og/:tipo/:chave     tipo = pedido | loja | agendar | confirmar | encaixe
//   GET /og/logo/:clienteId  logo da loja (o brandLogo é data-URL no banco)

const express = require('express');
const { clienteDoLink, marcaDoCliente, bufferDoLogo, TITULO, DESCRICAO } = require('../services/baileys/previaLink');
const prisma = require('../prisma');

const roteador = express.Router();
const TIPOS = new Set(['pedido', 'loja', 'agendar', 'confirmar', 'encaixe']);

function baseSite() {
  return (process.env.APP_URL_PUBLICA || process.env.VITE_URL_PUBLICA || 'https://sellergycloud.com').replace(/\/$/, '');
}
function baseApi(req) {
  const doEnv = String(process.env.API_URL_PUBLICA || '').replace(/\/$/, '');
  if (doEnv) return doEnv;
  const host = req.get('host');
  const proto = /^(localhost|127\.)/.test(host) ? req.protocol : 'https';
  return `${proto}://${host}`;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

roteador.get('/logo/:clienteId', async (req, res) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.clienteId)) return res.status(404).end();
    const c = await prisma.cliente.findUnique({ where: { id: req.params.clienteId }, select: { brandLogo: true } });
    const logo = c?.brandLogo || '';
    if (/^https:\/\//.test(logo)) return res.redirect(302, logo);
    const tipo = (logo.match(/^data:(image\/[a-z+.-]+);base64,/i) || [])[1];
    const buf = tipo ? await bufferDoLogo(logo) : null;
    if (!buf) return res.redirect(302, `${baseSite()}/logo-sellergy.png`);
    res.set({ 'Content-Type': tipo, 'Cache-Control': 'public, max-age=3600', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    return res.send(buf);
  } catch (e) {
    console.error('[og/logo]', e?.message);
    return res.status(500).end();
  }
});

roteador.get('/:tipo/:chave', async (req, res) => {
  const { tipo, chave } = req.params;
  const original = `${baseSite()}/${encodeURIComponent(tipo)}/${encodeURIComponent(chave)}`;
  try {
    if (!TIPOS.has(tipo) || !/^[A-Za-z0-9_-]{3,80}$/.test(chave)) return res.status(404).end();
    const clienteId = await clienteDoLink({ tipo, chave });
    const marca = clienteId ? await marcaDoCliente(clienteId) : null;
    if (!marca?.nome) return res.redirect(302, original);
    const titulo = TITULO[tipo](marca.nome);
    const descricao = DESCRICAO[tipo];
    const imagem = marca.temLogo ? `${baseApi(req)}/og/logo/${clienteId}` : `${baseSite()}/logo-sellergy.png`;
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' });
    return res.send(`<!doctype html>
<html lang="pt-BR"><head>
<meta charset="utf-8">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(descricao)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(marca.nome)}">
<meta property="og:title" content="${esc(titulo)}">
<meta property="og:description" content="${esc(descricao)}">
<meta property="og:image" content="${esc(imagem)}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${esc(titulo)}">
<meta name="twitter:description" content="${esc(descricao)}">
<meta name="twitter:image" content="${esc(imagem)}">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=${esc(original)}">
</head><body><a href="${esc(original)}">${esc(titulo)}</a></body></html>`);
  } catch (e) {
    console.error('[og]', e?.message);
    return res.redirect(302, original);
  }
});

module.exports = roteador;
