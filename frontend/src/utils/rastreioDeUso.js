// =====================================================================
// RASTREIO DE USO — o que a loja usa, onde clica e onde dá erro
// =====================================================================
// Roda só no sistema do cliente (ClientLayout). Junta na memória e manda em
// lotes pro servidor (POST /telemetria/uso), que soma por dia e mostra no
// CRM em "Saúde das lojas".
//
// O que conta: tela aberta e tempo nela, de qual tela pra qual a pessoa foi,
// botão clicado (só o texto do botão), erro de tela e erro de API.
// O que NÃO sai daqui: o que foi digitado, nomes de clientes, valores,
// telefones, e-mails. Clique em item de lista vira "Item de lista"; ids
// saem das rotas. O servidor confere tudo de novo antes de guardar.
// Nunca atrapalha quem está usando: qualquer falha aqui é engolida.
// =====================================================================
import api, { enviarEmSegundoPlano } from '../services/api';

const INTERVALO_MS = 30_000;
const MAX_NA_FILA = 60;
const MAX_SEGUNDOS_POR_VISITA = 30 * 60;

const fila = new Map();
let tela = null;
let visivelDesde = null;
let acumuladoMs = 0;

export function rotaLimpa(caminho) {
  return String(caminho || '').split(/[?#]/)[0]
    .split('/')
    .map((p) => (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(p) || /^\d+$/.test(p) || p.length > 40 ? ':id' : p))
    .join('/')
    .replace(/\/+$/, '') || '/';
}

function somar(t, a, b = '', n = 1, s = 0) {
  if (!a) return;
  const k = `${t}|${a}|${b}`;
  const atual = fila.get(k);
  if (atual) { atual.n += n; atual.s += s; } else if (fila.size < MAX_NA_FILA) fila.set(k, { t, a, b, n, s });
}

function fecharTempo() {
  if (!tela) return;
  if (visivelDesde) acumuladoMs += Date.now() - visivelDesde;
  const s = Math.min(MAX_SEGUNDOS_POR_VISITA, Math.round(acumuladoMs / 1000));
  if (s > 0) somar('TELA', tela, '', 0, s);
  acumuladoMs = 0;
  visivelDesde = document.visibilityState === 'visible' ? Date.now() : null;
}

/** Chamado pelo ClientLayout a cada troca de rota. */
export function telaMudou(caminho) {
  try {
    const nova = rotaLimpa(caminho);
    if (nova === tela) return;
    fecharTempo();
    if (tela) somar('FLUXO', tela, nova);
    tela = nova;
    visivelDesde = document.visibilityState === 'visible' ? Date.now() : null;
    somar('TELA', nova);
  } catch { /* rastreio nunca quebra a tela */ }
}

function enviar() {
  try {
    fecharTempo();
    if (fila.size === 0) return;
    const itens = [...fila.values()].map((i) => ({ t: i.t, a: i.a, b: i.b || undefined, n: i.n || undefined, s: i.s || undefined }));
    fila.clear();
    enviarEmSegundoPlano('/telemetria/uso', { itens });
  } catch { /* idem */ }
}

function rotuloDoClique(alvoBruto) {
  const el = alvoBruto?.closest?.('button, a, [role="button"], [role="tab"], [role="menuitem"], summary');
  if (!el || el.closest('[data-sem-rastreio]')) return null;
  // Linha de tabela, opção de lista e cartão costumam trazer nome de gente: não lemos o texto.
  if (el.closest('tbody, [role="row"], [role="option"], [role="listbox"], [role="listitem"], [draggable="true"]')) return 'Item de lista';
  const texto = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').replace(/\s+/g, ' ').trim();
  if (texto.length < 2 || texto.split(' ').length > 5) return null;
  return texto.slice(0, 48);
}

function aoClicar(e) {
  try {
    const rotulo = rotuloDoClique(e.target);
    if (rotulo && tela) somar('CLIQUE', tela, rotulo);
  } catch { /* idem */ }
}

function aoErro(e) {
  try {
    const msg = e?.message || e?.reason?.message || (typeof e?.reason === 'string' ? e.reason : '');
    // Erro de requisição já entra como ERRO_API; extensão do navegador não é problema nosso.
    if (!msg || !tela || e?.reason?.isAxiosError || /^Script error\.?$|ResizeObserver|extension:\/\//i.test(msg)) return;
    somar('ERRO_TELA', tela, String(msg).slice(0, 160));
  } catch { /* idem */ }
}

function aoMudarVisibilidade() {
  if (document.visibilityState === 'hidden') {
    if (visivelDesde) { acumuladoMs += Date.now() - visivelDesde; visivelDesde = null; }
    enviar();
  } else if (!visivelDesde) visivelDesde = Date.now();
}

function erroDeApi(erro) {
  try {
    const cfg = erro?.config;
    const status = erro?.response?.status || 0;
    const cancelado = erro?.code === 'ERR_CANCELED';
    // 401 = sessão expirou; 402 = conta em modo leitura (o aviso já aparece na tela).
    if (cfg && tela && !cancelado && status !== 401 && status !== 402) {
      const rota = rotaLimpa(String(cfg.url || '').replace(/^https?:\/\/[^/]+/, ''));
      somar('ERRO_API', tela, `${String(cfg.method || 'get').toUpperCase()} ${rota.startsWith('/') ? rota : `/${rota}`} ${status}`);
    }
  } catch { /* idem */ }
  return Promise.reject(erro);
}

/** Liga o rastreio. Devolve a função que desliga (o ClientLayout chama ao sair). */
export function iniciarRastreio() {
  const interceptador = api.interceptors.response.use(undefined, erroDeApi);
  document.addEventListener('click', aoClicar, true);
  window.addEventListener('error', aoErro);
  window.addEventListener('unhandledrejection', aoErro);
  document.addEventListener('visibilitychange', aoMudarVisibilidade);
  window.addEventListener('pagehide', enviar);
  const relogio = setInterval(enviar, INTERVALO_MS);
  return () => {
    enviar();
    clearInterval(relogio);
    api.interceptors.response.eject(interceptador);
    document.removeEventListener('click', aoClicar, true);
    window.removeEventListener('error', aoErro);
    window.removeEventListener('unhandledrejection', aoErro);
    document.removeEventListener('visibilitychange', aoMudarVisibilidade);
    window.removeEventListener('pagehide', enviar);
    tela = null; visivelDesde = null; acumuladoMs = 0;
  };
}
