import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3333',
  // A sessao viaja num cookie httpOnly emitido pela API. Como o front roda em
  // outro dominio, sem `withCredentials` o navegador nao anexa esse cookie e
  // toda requisicao autenticada volta 401.
  withCredentials: true,
});

// Segredo de CSRF entregue pela API no corpo de /login e /perfil.
// Fica SO em memoria de proposito: gravar em localStorage recriaria exatamente o
// problema que o cookie httpOnly resolveu (dado de sessao legivel por um XSS).
// A cada recarga da pagina o valor volta pelo /perfil.
let csrfEmMemoria = null;

export function definirCsrf(valor) {
  csrfEmMemoria = valor || null;
}

// Limpeza unica do token que versoes anteriores guardavam no navegador. Sem
// isso, a credencial antiga continuaria exposta ao JavaScript ate o usuario
// limpar os dados do site na mao.
try {
  localStorage.removeItem('@sellergy:token');
} catch { /* navegador com storage bloqueado: nada a fazer */ }

// Envio que nao pode atrapalhar a tela (rastreio de uso): nao entra na conta
// de gravacoes pendentes, nao dispara o tratamento de erro do axios e
// sobrevive ao fechar da aba (keepalive). Falha em silencio.
export function enviarEmSegundoPlano(caminho, corpo) {
  if (!csrfEmMemoria) return;
  try {
    fetch(`${api.defaults.baseURL}${caminho}`, {
      method: 'POST',
      credentials: 'include',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfEmMemoria },
      body: JSON.stringify(corpo),
    }).catch(() => {});
  } catch { /* sem rede: perde o lote, nada mais */ }
}

// Conta as gravacoes em andamento (POST/PUT/PATCH/DELETE). O Modal usa isso
// pra segurar o segundo clique em Salvar ate a primeira terminar.
let escritasPendentes = 0;
export const haEscritaPendente = () => escritasPendentes > 0;
const ehEscrita = (c) => c && !['get', 'head', 'options'].includes(String(c.method || 'get').toLowerCase());
const fimEscrita = (c) => { if (ehEscrita(c)) escritasPendentes = Math.max(0, escritasPendentes - 1); };

api.interceptors.request.use((config) => {
  if (ehEscrita(config)) escritasPendentes += 1;
  // O cabecalho prova que a requisicao partiu do nosso front: um site atacante
  // consegue fazer o navegador enviar o cookie, mas nao consegue ler este valor.
  if (csrfEmMemoria) {
    config.headers['X-CSRF-Token'] = csrfEmMemoria;
  }
  return config;
});

// Admin sem o codigo em 2 etapas, com ADMIN_2FA_OBRIGATORIO ligado: a API
// barra tudo (403) menos perfil/configurar/ativar. Leva direto pra tela de
// configurar o codigo, com o aviso ligado pela query string.
export const ROTA_CONFIGURAR_2FA = '/admin/configuracoes/perfil';
export const EVENTO_SESSAO_EXPIRADA = 'sellergy:sessao-expirada';

api.interceptors.response.use(
  (resposta) => { fimEscrita(resposta?.config); return resposta; },
  (erro) => {
    fimEscrita(erro?.config);
    // Parte da API responde { error } e parte { erro }; as telas leem `erro`.
    // Normaliza aqui pra mensagem certa sempre aparecer (o servidor tambem manda os dois).
    const dados = erro?.response?.data;
    if (dados && typeof dados === 'object' && !Array.isArray(dados)) {
      if (dados.erro == null && typeof dados.error === 'string') dados.erro = dados.error;
      if (dados.error == null && typeof dados.erro === 'string') dados.error = dados.erro;
    }
    if (erro?.response?.status === 403 && erro.response.data?.codigo === 'ADMIN_2FA_OBRIGATORIO') {
      if (typeof window !== 'undefined' && window.location.pathname !== ROTA_CONFIGURAR_2FA) {
        window.location.assign(`${ROTA_CONFIGURAR_2FA}?aviso=2fa`);
      }
    }
    // Sessao vencida com a tela aberta (o token do admin vale 12h, o do cliente
    // 7 dias): em vez de cada tela mostrar "Token invalido ou expirado", avisa a
    // loja de sessao, que manda pro login. Fora: login/2FA e rotas publicas.
    const caminho = String(erro?.config?.url || '');
    if (erro?.response?.status === 401
      && /^token (invalido|nao fornecido)/i.test(String(dados?.erro || ''))
      && !/^\/?(autenticacao|publico)\//.test(caminho)
      && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(EVENTO_SESSAO_EXPIRADA));
    }
    return Promise.reject(erro);
  },
);

// URL publica do backend para colar em servicos externos (Meta, MP, etc).
// Vem de VITE_URL_PUBLICA (o dominio publico, ex.: api.sellergycloud.com).
// Fallback para a baseURL da API quando nao definida.
export function urlPublica() {
  const publica = import.meta.env.VITE_URL_PUBLICA;
  const base = publica || api.defaults.baseURL || '';
  return base.replace(/\/$/, '');
}

export default api;
