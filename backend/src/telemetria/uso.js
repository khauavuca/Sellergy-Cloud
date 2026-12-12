// =====================================================================
// USO E ERROS DE CADA LOJA — o que o navegador do cliente conta pro CRM
// =====================================================================
// O sistema do cliente (frontend/src/utils/rastreioDeUso.js) manda, em
// lotes, o que aconteceu na tela: tela aberta e tempo nela, botao clicado,
// de qual tela pra qual ele foi, erro de tela e erro de API. Aqui isso e
// limpo e SOMADO POR DIA (tabela uso_diario); nao guardamos evento a evento.
//
// PRIVACIDADE: nada de dado pessoal. Ids e numeros saem das rotas, textos
// sao cortados, e e-mail, telefone, CPF/CNPJ e valores em dinheiro sao
// descartados. O que entra e nome de tela e rotulo de botao.
// =====================================================================

const crypto = require('crypto');

const TIPOS = new Set(['TELA', 'CLIQUE', 'FLUXO', 'ERRO_TELA', 'ERRO_API']);
const MAX_ITENS = 80;
const MAX_QUANTIDADE = 500;
const MAX_SEGUNDOS = 4 * 60 * 60;
const FUSO = 'America/Sao_Paulo';

/** "/app/vendas/8f3a…/editar" -> "/app/vendas/:id/editar". Sem query nem hash. PURA. */
function normalizarRota(rota) {
  const limpa = String(rota || '').split(/[?#]/)[0].trim().slice(0, 200);
  if (!limpa.startsWith('/')) return '';
  return limpa
    .split('/')
    .map((p) => (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(p) || /^\d+$/.test(p) || /^[0-9a-f]{16,}$/i.test(p) || p.length > 40 ? ':id' : p))
    .join('/')
    .replace(/\/+$/, '') || '/';
}

/** Tem cara de dado pessoal ou valor? (e-mail, telefone, documento, dinheiro, id). PURA. */
function pareceDadoPessoal(texto) {
  const t = String(texto || '');
  return /@/.test(t) || /R\$/.test(t) || /\d{4,}/.test(t.replace(/[\s().\-/]/g, '')) || /[0-9a-f]{8}-[0-9a-f]{4}-/i.test(t);
}

/** Rotulo de botao: curto, uma linha, sem dado pessoal. '' = descartar. PURA. */
function limparRotulo(texto) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 48);
  if (t.length < 2 || pareceDadoPessoal(t)) return '';
  return t;
}

/** Mensagem de erro: uma linha, sem ids, numeros longos, e-mails ou enderecos. PURA. */
function limparMensagem(texto) {
  return String(texto || '')
    .replace(/\s+/g, ' ')
    .replace(/https?:\/\/\S+/gi, '(endereço)')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '(e-mail)')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\d{4,}/g, '#')
    .trim()
    .slice(0, 160);
}

/** "POST /vendas/:id 422" a partir do que o navegador mandou. '' = descartar. PURA. */
function limparChamada(texto) {
  const m = /^(GET|POST|PUT|PATCH|DELETE)\s+(\S+)\s+(\d{3}|0)$/.exec(String(texto || '').trim());
  if (!m) return '';
  const rota = normalizarRota(m[2].startsWith('/') ? m[2] : `/${m[2]}`);
  return rota ? `${m[1]} ${rota} ${m[3] === '0' ? 'sem resposta' : m[3]}` : '';
}

/**
 * Limpa um lote vindo do navegador. Item invalido e descartado em silencio
 * (telemetria nunca devolve erro pro cliente). PURA.
 * @param {Array<{t:string,a:string,b?:string,n?:number,s?:number}>} itens
 * @returns {Array<{tipo:string,chave:string,chave2:string,quantidade:number,segundos:number}>}
 */
function limparLote(itens) {
  if (!Array.isArray(itens)) return [];
  const soma = new Map();
  for (const bruto of itens.slice(0, MAX_ITENS)) {
    if (!bruto || typeof bruto !== 'object' || !TIPOS.has(bruto.t)) continue;
    const chave = normalizarRota(bruto.a);
    if (!chave) continue;
    let chave2 = '';
    if (bruto.t === 'CLIQUE') chave2 = limparRotulo(bruto.b);
    else if (bruto.t === 'FLUXO') chave2 = normalizarRota(bruto.b);
    else if (bruto.t === 'ERRO_TELA') chave2 = limparMensagem(bruto.b);
    else if (bruto.t === 'ERRO_API') chave2 = limparChamada(bruto.b);
    if (bruto.t !== 'TELA' && !chave2) continue;
    if (bruto.t === 'FLUXO' && chave2 === chave) continue;
    const quantidade = Math.min(MAX_QUANTIDADE, Math.max(1, Math.floor(Number(bruto.n) || 1)));
    const segundos = bruto.t === 'TELA' ? Math.min(MAX_SEGUNDOS, Math.max(0, Math.floor(Number(bruto.s) || 0))) : 0;
    const k = `${bruto.t}\u0000${chave}\u0000${chave2}`;
    const atual = soma.get(k);
    if (atual) { atual.quantidade = Math.min(MAX_QUANTIDADE, atual.quantidade + quantidade); atual.segundos = Math.min(MAX_SEGUNDOS, atual.segundos + segundos); }
    else soma.set(k, { tipo: bruto.t, chave, chave2, quantidade, segundos });
  }
  return [...soma.values()];
}

/** Dia (AAAA-MM-DD) no fuso da operacao. PURA. */
function diaDe(agora = new Date()) {
  return agora.toLocaleDateString('en-CA', { timeZone: FUSO });
}

/** Soma o lote no dia de hoje da loja. */
async function registrar(clienteId, itens, agora = new Date()) {
  const limpos = limparLote(itens);
  if (!clienteId || limpos.length === 0) return 0;
  const prisma = require('../prisma');
  const dia = new Date(`${diaDe(agora)}T00:00:00.000Z`);
  for (const i of limpos) {
    await prisma.$executeRaw`
      INSERT INTO "uso_diario" ("id", "clienteId", "dia", "tipo", "chave", "chave2", "quantidade", "segundos", "ultimoEm")
      VALUES (${crypto.randomUUID()}, ${clienteId}, ${dia}::date, ${i.tipo}, ${i.chave}, ${i.chave2}, ${i.quantidade}, ${i.segundos}, ${agora})
      ON CONFLICT ("clienteId", "dia", "tipo", "chave", "chave2")
      DO UPDATE SET "quantidade" = "uso_diario"."quantidade" + EXCLUDED."quantidade",
                    "segundos" = "uso_diario"."segundos" + EXCLUDED."segundos",
                    "ultimoEm" = EXCLUDED."ultimoEm"`;
  }
  return limpos.length;
}

/** Rotina: apaga o que passou de `dias` (padrao 180). */
async function limparAntigos(dias = 180, agora = new Date()) {
  const prisma = require('../prisma');
  const corte = new Date(agora.getTime() - dias * 24 * 60 * 60 * 1000);
  const r = await prisma.usoDiario.deleteMany({ where: { dia: { lt: corte } } });
  return r.count;
}

module.exports = { registrar, limparLote, limparAntigos, normalizarRota, limparRotulo, limparMensagem, limparChamada, pareceDadoPessoal, diaDe, TIPOS };
