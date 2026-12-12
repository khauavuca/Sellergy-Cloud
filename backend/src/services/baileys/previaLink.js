// Prévia dos links que o WhatsApp Web (Baileys) manda pro cliente final.
//
// Sem isso o Baileys abre o link e lê a página, que é o index.html do SPA,
// igual pra todo mundo: a prévia saía com o logo e o nome do Sellergy. Aqui,
// quando o texto tem um link público nosso (pedido, loja, agenda, confirmação
// ou encaixe), a prévia é montada com o nome e o logo da loja dona do link.
// Link de fora (ou que não achamos a loja) segue o caminho normal do Baileys.

const prisma = require('../../prisma');

const CAMINHOS = /^\/(pedido|loja|agendar|confirmar|encaixe)\/([A-Za-z0-9_-]{3,80})\/?$/;
const CACHE_MS = 10 * 60 * 1000;
const cacheMarca = new Map(); // clienteId -> { em, marca }

function baseUrlPublica() {
  return (process.env.APP_URL_PUBLICA || process.env.VITE_URL_PUBLICA || 'http://localhost:5173').replace(/\/$/, '');
}

/** Primeiro link público nosso no texto: { url, tipo, chave } ou null. */
function linkPublico(texto, base = baseUrlPublica()) {
  let host;
  try { host = new URL(base).host; } catch { return null; }
  const achados = String(texto || '').match(/https?:\/\/[^\s<>"']+/g) || [];
  for (const bruto of achados) {
    const url = bruto.replace(/[),.;:!?]+$/, '');
    let u;
    try { u = new URL(url); } catch { continue; }
    if (u.host !== host) continue;
    const m = u.pathname.match(CAMINHOS);
    if (m) return { url, tipo: m[1], chave: m[2] };
  }
  return null;
}

async function clienteDoLink({ tipo, chave }) {
  if (tipo === 'loja' || tipo === 'agendar') {
    if (!/^[a-z0-9-]{3,60}$/.test(chave)) return null;
    return (await prisma.cliente.findUnique({ where: { slugPublico: chave }, select: { id: true } }))?.id || null;
  }
  if (tipo === 'pedido') {
    return (await prisma.pedido.findUnique({ where: { tokenPublico: chave }, select: { clienteId: true } }))?.clienteId || null;
  }
  if (tipo === 'confirmar') {
    return (await prisma.agendamento.findUnique({ where: { tokenConfirmacao: chave }, select: { clienteId: true } }))?.clienteId || null;
  }
  if (tipo === 'encaixe') {
    const envio = await prisma.ofertaEncaixeEnvio.findUnique({ where: { token: chave }, select: { oferta: { select: { clienteId: true } } } });
    return envio?.oferta?.clienteId || null;
  }
  return null;
}

/** Logo (data-URL ou https) em Buffer, ou null. */
async function bufferDoLogo(logo) {
  if (!logo) return null;
  const m = String(logo).match(/^data:image\/[a-z+.-]+;base64,(.+)$/i);
  if (m) return Buffer.from(m[1], 'base64');
  if (/^https:\/\//.test(logo)) {
    const resp = await fetch(logo, { signal: AbortSignal.timeout(4000) });
    if (!resp.ok) return null;
    return Buffer.from(await resp.arrayBuffer());
  }
  return null;
}

async function marcaDoCliente(clienteId) {
  const guardada = cacheMarca.get(clienteId);
  if (guardada && Date.now() - guardada.em < CACHE_MS) return guardada.marca;
  const c = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { nome: true, brandNome: true, brandLogo: true } });
  if (!c) return null;
  let miniatura;
  try {
    const buf = await bufferDoLogo(c.brandLogo);
    if (buf) {
      const { extractImageThumb } = require('@whiskeysockets/baileys');
      miniatura = (await extractImageThumb(buf, 192)).buffer;
    }
  } catch (e) {
    console.warn('[previaLink] logo sem miniatura', e?.message);
  }
  const marca = { nome: c.brandNome || c.nome, miniatura, temLogo: Boolean(c.brandLogo) };
  cacheMarca.set(clienteId, { em: Date.now(), marca });
  return marca;
}

const DESCRICAO = {
  pedido: 'Acompanhe e pague o seu pedido por aqui.',
  loja: 'Veja os produtos e faça o seu pedido.',
  agendar: 'Escolha o serviço e o melhor horário.',
  confirmar: 'Confirme ou remarque o seu horário.',
  encaixe: 'Abriu um horário pra você.',
};
const TITULO = {
  pedido: (n) => `${n} · seu pedido`,
  loja: (n) => n,
  agendar: (n) => `${n} · agendamento`,
  confirmar: (n) => `${n} · seu horário`,
  encaixe: (n) => `${n} · horário livre`,
};

/**
 * linkPreview pro sock.sendMessage({ text, linkPreview }) quando o texto tem
 * link público nosso; undefined (deixa o Baileys decidir) nos outros casos.
 */
async function previaDoTexto(texto) {
  try {
    const link = linkPublico(texto);
    if (!link) return undefined;
    const clienteId = await clienteDoLink(link);
    if (!clienteId) return undefined;
    const marca = await marcaDoCliente(clienteId);
    if (!marca?.nome) return undefined;
    return {
      'canonical-url': link.url,
      'matched-text': link.url,
      title: TITULO[link.tipo](marca.nome),
      description: DESCRICAO[link.tipo],
      ...(marca.miniatura ? { jpegThumbnail: marca.miniatura } : {}),
    };
  } catch (e) {
    console.warn('[previaLink] falhou', e?.message);
    return undefined;
  }
}

module.exports = { previaDoTexto, linkPublico, clienteDoLink, marcaDoCliente, bufferDoLogo, TITULO, DESCRICAO, _cacheMarca: cacheMarca };
