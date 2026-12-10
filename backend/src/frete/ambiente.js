// Credenciais do APLICATIVO do Sellergy no Melhor Envio (uma so, da
// plataforma). Vem do ambiente, nunca do banco nem do navegador:
//   MELHOR_ENVIO_CLIENT_ID, MELHOR_ENVIO_CLIENT_SECRET
//   MELHOR_ENVIO_SANDBOX=true   (homologacao; qualquer outro valor = producao)
//   MELHOR_ENVIO_CONTATO        (e-mail tecnico; o Melhor Envio exige no User-Agent)
// A conta de cada lojista entra por OAuth2 (frete/integracao.js).

function ambiente() {
  const sandbox = String(process.env.MELHOR_ENVIO_SANDBOX || '').toLowerCase() === 'true';
  const clientId = String(process.env.MELHOR_ENVIO_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.MELHOR_ENVIO_CLIENT_SECRET || '').trim();
  const contato = String(process.env.MELHOR_ENVIO_CONTATO || '').trim();
  const app = (process.env.APP_URL_PUBLICA || process.env.VITE_URL_PUBLICA || 'http://localhost:5173').replace(/\/$/, '');
  return {
    sandbox,
    clientId,
    clientSecret,
    configurado: Boolean(clientId && clientSecret),
    baseUrl: sandbox ? 'https://sandbox.melhorenvio.com.br' : 'https://melhorenvio.com.br',
    // Tem que ser IGUAL a cadastrada no aplicativo do Melhor Envio.
    redirectUri: `${app}/app/pedidos/melhor-envio`,
    userAgent: `Sellergy (${contato || 'suporte@sellergycloud.com'})`,
  };
}

// So o que o app usa (menor privilegio): cotar, carrinho, pagar com o saldo,
// gerar, imprimir, cancelar, acompanhar e o nome da conta. Nada de editar
// cadastro, cupons ou extrato da carteira.
const ESCOPOS = [
  'shipping-calculate', 'shipping-companies', 'cart-read', 'cart-write', 'shipping-checkout', 'shipping-generate',
  'shipping-print', 'shipping-cancel', 'shipping-tracking', 'orders-read', 'users-read', 'ecommerce-shipping',
];

module.exports = { ambiente, ESCOPOS };
