// Credenciais do APLICATIVO do Sellergy no Melhor Envio (uma so, da
// plataforma, vale pra todos os clientes). Duas fontes, nesta ordem:
//   1. CRM (Admin > Integracoes > Melhor Envio): credencial de plataforma
//      MELHOR_ENVIO_APP, cifrada no banco. Campos: clientId, clientSecret,
//      sandbox ('true' = ambiente de teste) e contato (e-mail tecnico).
//   2. Variaveis de ambiente (reserva): MELHOR_ENVIO_CLIENT_ID,
//      MELHOR_ENVIO_CLIENT_SECRET, MELHOR_ENVIO_SANDBOX, MELHOR_ENVIO_CONTATO.
// O segredo nunca vai pro navegador nem pro log. A conta de cada lojista
// entra por OAuth2 (frete/integracao.js).
//
// ambiente() e sincrono e le uma copia em memoria; quem atende requisicao
// chama garantirAmbiente() antes (middleware carregarAmbiente), que relê o
// banco no maximo a cada minuto. Salvar ou remover no CRM recarrega na hora.

const TIPO_CREDENCIAL = 'MELHOR_ENVIO_APP';
const VALIDADE_MS = 60 * 1000;

let doBanco = null; // { clientId, clientSecret, sandbox, contato } | null
let lidoEm = 0;
let lendo = null;

/** Junta a chave do CRM (se houver) com a reserva do ambiente. PURA. */
function montar(banco, env) {
  const txt = (v) => (typeof v === 'string' ? v.trim() : '');
  const usaBanco = Boolean(txt(banco?.clientId) && txt(banco?.clientSecret));
  const clientId = usaBanco ? txt(banco.clientId) : txt(env.MELHOR_ENVIO_CLIENT_ID);
  const clientSecret = usaBanco ? txt(banco.clientSecret) : txt(env.MELHOR_ENVIO_CLIENT_SECRET);
  const sandbox = (usaBanco ? txt(banco.sandbox) : txt(env.MELHOR_ENVIO_SANDBOX)).toLowerCase() === 'true';
  const contato = (usaBanco ? txt(banco.contato) : '') || txt(env.MELHOR_ENVIO_CONTATO);
  const app = (env.APP_URL_PUBLICA || env.VITE_URL_PUBLICA || 'http://localhost:5173').replace(/\/$/, '');
  return {
    sandbox,
    clientId,
    clientSecret,
    configurado: Boolean(clientId && clientSecret),
    origem: usaBanco ? 'crm' : clientId && clientSecret ? 'servidor' : null,
    baseUrl: sandbox ? 'https://sandbox.melhorenvio.com.br' : 'https://melhorenvio.com.br',
    // Tem que ser IGUAL a cadastrada no aplicativo do Melhor Envio.
    redirectUri: `${app}/app/pedidos/melhor-envio`,
    userAgent: `Sellergy (${contato || 'suporte@sellergycloud.com'})`,
  };
}

function ambiente() {
  return montar(doBanco, process.env);
}

/** Relê a chave do CRM (cifrada no banco). Falha de leitura mantem a copia anterior. */
async function recarregarAmbiente() {
  if (lendo) return lendo;
  lendo = (async () => {
    try {
      const c = await require('../credenciais').carregarCredencialPlataforma(TIPO_CREDENCIAL);
      doBanco = c?.dados && typeof c.dados === 'object' ? c.dados : null;
      lidoEm = Date.now();
    } catch (e) {
      console.error('[frete/ambiente] nao deu pra ler a chave do Melhor Envio:', e?.message);
      // Tenta de novo em 10 s, sem martelar o banco.
      lidoEm = Date.now() - VALIDADE_MS + 10 * 1000;
    } finally {
      lendo = null;
    }
    return ambiente();
  })();
  return lendo;
}

async function garantirAmbiente() {
  if (Date.now() - lidoEm < VALIDADE_MS) return ambiente();
  return recarregarAmbiente();
}

/** Middleware: deixa a chave do Melhor Envio em dia antes da rota. Nunca barra a requisicao. */
function carregarAmbiente(req, res, next) {
  garantirAmbiente().then(() => next(), () => next());
}

// So o que o app usa (menor privilegio): cotar, carrinho, pagar com o saldo,
// gerar, imprimir, cancelar, acompanhar e o nome da conta. Nada de editar
// cadastro, cupons ou extrato da carteira.
const ESCOPOS = [
  'shipping-calculate', 'shipping-companies', 'cart-read', 'cart-write', 'shipping-checkout', 'shipping-generate',
  'shipping-print', 'shipping-cancel', 'shipping-tracking', 'orders-read', 'users-read', 'ecommerce-shipping',
];

module.exports = { ambiente, garantirAmbiente, recarregarAmbiente, carregarAmbiente, ESCOPOS, TIPO_CREDENCIAL, _internos: { montar } };
