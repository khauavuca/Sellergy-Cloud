// Catalogo de servicos do Melhor Envio (PAC, SEDEX, .Package...) com a
// transportadora, e a logo de cada uma. A lista e publica (nao usa a conta do
// lojista) e muda raramente: fica em memoria por algumas horas.
//
// A logo e servida PELA NOSSA API (rota /publico/loja/logo-transportadora/:id):
// a politica de conteudo do app so aceita imagem do proprio dominio, e assim o
// navegador do cliente final nao fala com terceiros. So busca em host do
// Melhor Envio (https) e so repassa PNG/JPEG/WebP/GIF de tamanho pequeno.
const me = require('../adapters/frete/melhorEnvio');
const { fetchComRetentativa } = require('../utils/httpSeguro');

const TTL_LISTA_MS = 6 * 3600 * 1000;
const TTL_LOGO_MS = 24 * 3600 * 1000;
const MAX_LOGO = 300 * 1024;
const TIPOS = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

let lista = { ate: 0, servicos: [] };
let buscando = null;
const logos = new Map(); // transportadoraId -> { ate, tipo, buf } | { ate, vazio: true }

async function listarServicos() {
  if (lista.ate > Date.now() && lista.servicos.length) return lista.servicos;
  if (!buscando) {
    buscando = me.listarServicos()
      .then((s) => { if (s.length) lista = { ate: Date.now() + TTL_LISTA_MS, servicos: s }; return lista.servicos; })
      // Fora do ar: segue com a lista antiga (se houver).
      .catch((e) => { console.error('[frete/servicos]', e?.status || '', e?.message); return lista.servicos; })
      .finally(() => { buscando = null; });
  }
  return buscando;
}

/** Servicos agrupados por transportadora, pra tela de configuracao. */
async function transportadoras() {
  const servicos = await listarServicos();
  const mapa = new Map();
  for (const s of servicos) {
    // Servico que exige agencia de postagem nao e oferecido (a etiqueta nao sairia).
    if (!s.transportadoraId || s.exigeAgencia) continue;
    if (!mapa.has(s.transportadoraId)) mapa.set(s.transportadoraId, { id: s.transportadoraId, nome: s.transportadora, logo: `/publico/loja/logo-transportadora/${s.transportadoraId}`, servicos: [] });
    mapa.get(s.transportadoraId).servicos.push({ id: s.id, nome: s.nome });
  }
  return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Ids dos servicos que nao podem ser oferecidos (exigem agencia). Sem a lista, vale a fixa. */
async function servicosBloqueados() {
  const ids = new Set(me.SERVICOS_COM_AGENCIA);
  for (const s of await listarServicos().catch(() => [])) if (s.exigeAgencia) ids.add(s.id);
  return ids;
}

/** Imagem da logo: { tipo, buf } ou null. */
async function logoDaTransportadora(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1 || n > 100000) return null;
  const guardada = logos.get(n);
  if (guardada && guardada.ate > Date.now()) return guardada.vazio ? null : guardada;
  const servico = (await listarServicos()).find((s) => s.transportadoraId === n);
  const url = me.logoSegura(servico?.logo);
  let achada = null;
  if (url) {
    try {
      const r = await fetchComRetentativa(url, { method: 'GET', redirect: 'error' }, { timeoutMs: 6000, tentativas: 2 });
      const tipo = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (r.ok && TIPOS.has(tipo)) {
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 0 && buf.length <= MAX_LOGO) achada = { tipo, buf };
      }
    } catch { /* sem logo: a tela mostra o nome */ }
  }
  // Falha fica guardada por pouco tempo, pra nao martelar o provedor.
  logos.set(n, achada ? { ate: Date.now() + TTL_LOGO_MS, ...achada } : { ate: Date.now() + 10 * 60 * 1000, vazio: true });
  return achada;
}

module.exports = { listarServicos, transportadoras, logoDaTransportadora, servicosBloqueados };
