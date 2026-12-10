// Cliente HTTP do Melhor Envio (API v2). So fala com a API: nao conhece banco
// nem tenant. Quem chama passa o access token do lojista (frete/integracao.js).
//
// Seguranca:
//   - o host e fixo (producao ou sandbox, pelo ambiente): nada que vem de fora
//     escolhe pra onde a requisicao vai;
//   - nunca loga header, token nem corpo; o erro que sobe traz so o status e a
//     mensagem do provedor (sem dado do destinatario);
//   - POST que cria/compra NAO e repetido sozinho (fetchComRetentativa so
//     repete 429): um timeout no checkout nao pode comprar duas etiquetas.
// Ref.: https://docs.melhorenvio.com.br
const crypto = require('crypto');
const { fetchComRetentativa } = require('../../utils/httpSeguro');
const { ambiente, ESCOPOS } = require('../../frete/ambiente');

class ErroMelhorEnvio extends Error {
  constructor(mensagem, { status = 502, detalhe = null } = {}) {
    super(mensagem);
    this.status = status;
    this.detalhe = detalhe;
  }
}

/** Mensagem curta do erro do provedor, sem repassar o corpo inteiro. PURA. */
function mensagemDoErro(corpo, status) {
  let msg = null;
  if (corpo && typeof corpo === 'object') {
    if (typeof corpo.message === 'string') msg = corpo.message;
    else if (typeof corpo.error === 'string') msg = corpo.error;
    // Validacao: `errors` (padrao) ou `error` como objeto (carrinho).
    const campos = corpo.errors && typeof corpo.errors === 'object' ? corpo.errors : corpo.error && typeof corpo.error === 'object' ? corpo.error : null;
    if (campos) {
      const primeiro = Object.values(campos).flat(3).find((x) => typeof x === 'string');
      if (primeiro) msg = primeiro;
    }
  }
  return String(msg || `Melhor Envio respondeu ${status}.`).replace(/\s+/g, ' ').trim().slice(0, 240);
}

async function chamar(caminho, { token, metodo = 'GET', corpo, timeoutMs = 15000, tentativas = 2, formulario = false, bruto = false } = {}) {
  const amb = ambiente();
  const headers = { Accept: 'application/json', 'User-Agent': amb.userAgent };
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (corpo !== undefined) {
    if (formulario) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(corpo).toString();
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(corpo);
    }
  }
  let resp;
  try {
    resp = await fetchComRetentativa(`${amb.baseUrl}${caminho}`, { method: metodo, headers, body, redirect: 'error' }, { timeoutMs, tentativas });
  } catch (e) {
    throw new ErroMelhorEnvio(e?.codigo === 'TIMEOUT' ? 'O Melhor Envio demorou pra responder.' : 'Não deu pra falar com o Melhor Envio agora.', { status: 504 });
  }
  if (bruto && resp.ok) return resp;
  const txt = await resp.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { json = null; }
  if (!resp.ok) throw new ErroMelhorEnvio(mensagemDoErro(json, resp.status), { status: resp.status, detalhe: json && typeof json === 'object' ? { message: json.message, errors: json.errors } : null });
  return json;
}

// ---------------------------------------------------------------- OAuth2

function urlAutorizacao(state) {
  const amb = ambiente();
  const q = new URLSearchParams({ client_id: amb.clientId, redirect_uri: amb.redirectUri, response_type: 'code', state, scope: ESCOPOS.join(' ') });
  return `${amb.baseUrl}/oauth/authorize?${q}`;
}

function lerTokens(j) {
  if (!j || typeof j.access_token !== 'string' || typeof j.refresh_token !== 'string') {
    throw new ErroMelhorEnvio('O Melhor Envio não devolveu o acesso.', { status: 502 });
  }
  const segundos = Number(j.expires_in) > 0 ? Number(j.expires_in) : 30 * 24 * 3600;
  return { accessToken: j.access_token, refreshToken: j.refresh_token, expiraEm: new Date(Date.now() + segundos * 1000) };
}

async function trocarCodigo(code) {
  const amb = ambiente();
  const j = await chamar('/oauth/token', {
    metodo: 'POST', formulario: true, tentativas: 1,
    corpo: { grant_type: 'authorization_code', client_id: amb.clientId, client_secret: amb.clientSecret, redirect_uri: amb.redirectUri, code },
  });
  return lerTokens(j);
}

async function renovarToken(refreshToken) {
  const amb = ambiente();
  const j = await chamar('/oauth/token', {
    metodo: 'POST', formulario: true, tentativas: 1,
    corpo: { grant_type: 'refresh_token', client_id: amb.clientId, client_secret: amb.clientSecret, refresh_token: refreshToken },
  });
  return lerTokens(j);
}

// ---------------------------------------------------------------- Conta

async function dadosDaConta(token) {
  const j = await chamar('/api/v2/me', { token });
  return { nome: [j?.firstname, j?.lastname].filter(Boolean).join(' ').slice(0, 120) || null, email: typeof j?.email === 'string' ? j.email.slice(0, 160) : null };
}

async function saldo(token) {
  const j = await chamar('/api/v2/me/balance', { token });
  return Math.round(Number(j?.balance || 0) * 100) / 100;
}

// ---------------------------------------------------------------- Servicos e cotacao

/** So aceita logo hospedada no proprio Melhor Envio (https). PURA. */
function logoSegura(url) {
  try {
    const u = new URL(String(url || ''));
    const hostOk = u.hostname === 'melhorenvio.com.br' || u.hostname.endsWith('.melhorenvio.com.br');
    return u.protocol === 'https:' && hostOk && !u.username && !u.port ? u.toString() : null;
  } catch {
    return null;
  }
}

// Servicos que so aceitam o envio com uma agencia/unidade de postagem
// escolhida (o Sellergy ainda nao pede isso ao lojista): o carrinho recusa com
// 422 e a etiqueta nao sai. Conferido na API real em 10/12/2026:
//   12 = LATAM Cargo eFacil ("requer uma unidade LATAM Cargo valida")
//   35 = Total Express Standard ("O campo agencia e obrigatorio")
// Alem da lista, vale a regra que a propria API declara (options.agency_id required).
const SERVICOS_COM_AGENCIA = new Set([12, 35]);

/** O servico exige agencia de postagem? PURA. */
function exigeAgencia(s) {
  if (SERVICOS_COM_AGENCIA.has(Number(s?.id))) return true;
  const regra = s?.requirements?.rules?.['options.agency_id'];
  return Array.isArray(regra) ? regra.includes('required') : regra === 'required';
}

/** Lista publica de servicos (PAC, SEDEX, .Package...) com a transportadora. */
async function listarServicos() {
  const j = await chamar('/api/v2/me/shipment/services', {});
  return (Array.isArray(j) ? j : []).map((s) => ({
    id: Number(s.id),
    nome: String(s.name || '').slice(0, 60),
    transportadoraId: Number(s.company?.id) || null,
    transportadora: String(s.company?.name || '').slice(0, 60),
    logo: logoSegura(s.company?.picture),
    exigeAgencia: exigeAgencia(s),
  })).filter((s) => Number.isInteger(s.id) && s.id > 0 && s.nome && s.transportadora);
}

const centavos = (v) => Math.round(Number(v) * 100) / 100;

/** Uma linha da resposta de cotacao -> opcao normalizada, ou null se o servico nao atende. PURA. */
function lerCotacao(s) {
  if (!s || s.error) return null;
  const preco = centavos(s.custom_price ?? s.price);
  if (!(preco > 0)) return null;
  const prazo = Number(s.custom_delivery_time ?? s.delivery_time);
  const pacotes = Array.isArray(s.packages) ? s.packages : [];
  const volumes = pacotes.map((p) => ({
    pesoKg: Number(p.weight),
    alturaCm: Number(p.dimensions?.height),
    larguraCm: Number(p.dimensions?.width),
    comprimentoCm: Number(p.dimensions?.length),
  })).filter((v) => v.pesoKg > 0 && v.alturaCm > 0 && v.larguraCm > 0 && v.comprimentoCm > 0);
  if (!volumes.length) return null;
  return {
    servicoId: Number(s.id),
    servicoNome: String(s.name || '').slice(0, 60),
    transportadoraId: Number(s.company?.id) || null,
    transportadora: String(s.company?.name || '').slice(0, 60),
    logo: logoSegura(s.company?.picture),
    preco,
    prazoDias: Number.isFinite(prazo) && prazo > 0 ? Math.round(prazo) : null,
    volumes,
  };
}

/**
 * Cota os servicos pedidos entre dois CEPs.
 * @param {string} token
 * @param {{ cepOrigem:string, cepDestino:string, produtos:Array, servicos:number[], declararValor:boolean }} p
 */
async function cotar(token, { cepOrigem, cepDestino, produtos, servicos, declararValor = true }) {
  const j = await chamar('/api/v2/me/shipment/calculate', {
    token, metodo: 'POST', timeoutMs: 8000, tentativas: 2,
    corpo: {
      from: { postal_code: cepOrigem },
      to: { postal_code: cepDestino },
      products: produtos.map((p) => ({
        id: p.id, width: p.larguraCm, height: p.alturaCm, length: p.comprimentoCm, weight: p.pesoKg,
        insurance_value: declararValor ? p.valor : 0, quantity: p.quantidade,
      })),
      options: { receipt: false, own_hand: false },
      services: servicos.join(','),
    },
  });
  const lista = Array.isArray(j) ? j : j && typeof j === 'object' ? [j] : [];
  return lista.map(lerCotacao).filter(Boolean);
}

// ---------------------------------------------------------------- Compra da etiqueta

const pessoa = (p) => ({
  name: p.nome,
  phone: p.telefone || undefined,
  email: p.email || undefined,
  ...(String(p.documento || '').length === 14 ? { company_document: p.documento } : { document: p.documento || undefined }),
  address: p.rua,
  number: p.numero || 'S/N',
  complement: p.complemento || undefined,
  district: p.bairro,
  city: p.cidade,
  state_abbr: p.uf,
  country_id: 'BR',
  postal_code: p.cep,
  note: p.referencia || undefined,
});

/** Poe o envio no carrinho do lojista. Devolve { id, protocolo, preco }. */
async function adicionarAoCarrinho(token, { servicoId, remetente, destinatario, itens, volumes, valorDeclarado, referencia }) {
  const j = await chamar('/api/v2/me/cart', {
    token, metodo: 'POST', tentativas: 1,
    corpo: {
      service: servicoId,
      from: pessoa(remetente),
      to: pessoa(destinatario),
      products: itens.map((i) => ({ name: String(i.nome).slice(0, 100), quantity: i.quantidade, unitary_value: i.valor })),
      // Medidas inteiras (cm), como a API pede; arredonda pra cima.
      volumes: volumes.map((v) => ({ height: Math.ceil(v.alturaCm), width: Math.ceil(v.larguraCm), length: Math.ceil(v.comprimentoCm), weight: v.pesoKg })),
      options: {
        insurance_value: valorDeclarado,
        receipt: false,
        own_hand: false,
        reverse: false,
        // Sem NF-e: o Melhor Envio emite a declaracao de conteudo (DC-e).
        non_commercial: true,
        platform: 'Sellergy',
        tags: referencia ? [{ tag: String(referencia).slice(0, 60), url: null }] : undefined,
      },
    },
  });
  if (!j?.id) throw new ErroMelhorEnvio('O Melhor Envio não criou o envio.', { status: 502 });
  return { id: String(j.id), protocolo: j.protocol ? String(j.protocol) : null, preco: centavos(j.price) };
}

/** Paga com o saldo do lojista. */
async function comprar(token, idExterno) {
  return chamar('/api/v2/me/shipment/checkout', { token, metodo: 'POST', tentativas: 1, timeoutMs: 25000, corpo: { orders: [idExterno] } });
}

/** Gera a etiqueta ja paga. */
async function gerar(token, idExterno) {
  return chamar('/api/v2/me/shipment/generate', { token, metodo: 'POST', tentativas: 1, timeoutMs: 25000, corpo: { orders: [idExterno] } });
}

/** Tira do carrinho um envio que nao foi pago. */
async function removerDoCarrinho(token, idExterno) {
  return chamar(`/api/v2/me/cart/${encodeURIComponent(idExterno)}`, { token, metodo: 'DELETE', tentativas: 1 });
}

/** Situacao atual do envio no provedor: { status, rastreio, preco }. */
async function consultar(token, idExterno) {
  const j = await chamar(`/api/v2/me/orders/${encodeURIComponent(idExterno)}`, { token });
  return {
    status: String(j?.status || ''),
    rastreio: j?.tracking || j?.self_tracking || null,
    protocolo: j?.protocol ? String(j.protocol) : null,
    preco: centavos(j?.price || 0),
  };
}

/** Link de impressao (pagina do Melhor Envio). `private`: so abre com o lojista logado la. */
async function linkDeImpressao(token, idsExternos) {
  const j = await chamar('/api/v2/me/shipment/print', { token, metodo: 'POST', tentativas: 1, corpo: { mode: 'private', orders: idsExternos } });
  const ok = logoSegura(typeof j?.url === 'string' ? j.url : null);
  if (!ok) throw new ErroMelhorEnvio('O Melhor Envio não devolveu a etiqueta.', { status: 502 });
  return ok;
}

// Storage de arquivos: so bucket S3 (endereco "<bucket>.s3[.regiao].amazonaws.com").
// Outros servicos em amazonaws.com (EC2, ELB, API Gateway...) ficam de fora.
const HOST_S3 = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]\.s3([.-][a-z0-9-]+)?\.amazonaws\.com$/;

/** So aceita arquivo de etiqueta em https num bucket S3 ou no proprio site do Melhor Envio. PURA. */
function urlDeArquivoSegura(url) {
  try {
    const u = new URL(String(url || ''));
    const h = u.hostname;
    const hostOk = h === 'melhorenvio.com.br' || h.endsWith('.melhorenvio.com.br') || HOST_S3.test(h);
    return u.protocol === 'https:' && hostOk && !u.username && !u.port ? u.toString() : null;
  } catch {
    return null;
  }
}

/** A API devolve a URL do arquivo como string JSON ou nos campos {url} / {pdf}: so esses sao lidos. PURA. */
function acharUrl(j, formato) {
  if (typeof j === 'string') return j;
  if (j && typeof j === 'object' && !Array.isArray(j)) {
    for (const v of [j[formato], j.url]) if (typeof v === 'string' && /^https:\/\//.test(v)) return v;
  }
  return null;
}

/**
 * Baixa o PDF da etiqueta (ou da DACE, a declaracao de conteudo impressa).
 * O Melhor Envio devolve uma URL temporaria; o arquivo e buscado AQUI, no
 * servidor, pra URL (que da acesso aos dados do destinatario) nunca ir pro
 * navegador nem ficar em historico.
 * @returns {Promise<Buffer>}
 */
async function baixarPdf(token, idExterno, { dace = false } = {}) {
  const caminho = `/api/v2/me/imprimir/${dace ? 'dace/' : ''}pdf/${encodeURIComponent(idExterno)}`;
  const resp = await chamar(caminho, { token, bruto: true });
  const txt = await resp.text();
  let j = null;
  // So JSON: nada de garimpar URL em texto solto.
  try { j = JSON.parse(txt); } catch { j = null; }
  const url = urlDeArquivoSegura(acharUrl(j, 'pdf'));
  if (!url) throw new ErroMelhorEnvio('O Melhor Envio não devolveu o arquivo da etiqueta.', { status: 502 });
  let arq;
  try {
    arq = await fetchComRetentativa(url, { method: 'GET', redirect: 'error' }, { timeoutMs: 20000, tentativas: 2 });
  } catch {
    throw new ErroMelhorEnvio('Não deu pra baixar a etiqueta agora.', { status: 504 });
  }
  if (!arq.ok) throw new ErroMelhorEnvio('Não deu pra baixar a etiqueta agora.', { status: 502 });
  const buf = Buffer.from(await arq.arrayBuffer());
  // So repassa se for mesmo um PDF e de tamanho razoavel.
  if (buf.length < 5 || buf.length > 15 * 1024 * 1024 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new ErroMelhorEnvio('O arquivo da etiqueta veio inválido.', { status: 502 });
  }
  return buf;
}

/** A etiqueta ainda pode ser cancelada? */
async function podeCancelar(token, idExterno) {
  const j = await chamar('/api/v2/me/shipment/cancellable', { token, metodo: 'POST', tentativas: 1, corpo: { orders: [idExterno] } });
  return j?.[idExterno]?.cancellable === true;
}

/** Cancela a etiqueta (antes de postar). O valor volta pro saldo do lojista. */
async function cancelar(token, idExterno, descricao) {
  return chamar('/api/v2/me/shipment/cancel', {
    token, metodo: 'POST', tentativas: 1,
    corpo: { order: { id: idExterno, reason_id: '2', description: String(descricao || 'Pedido cancelado').slice(0, 200) } },
  });
}

// ---------------------------------------------------------------- Webhook

/**
 * Confere o X-ME-Signature: HMAC-SHA256 do corpo CRU com o secret do
 * aplicativo, em base64. Comparacao em tempo constante. PURA.
 */
function assinaturaValida(rawBody, assinatura, secret) {
  if (!secret || !Buffer.isBuffer(rawBody) || typeof assinatura !== 'string' || !assinatura) return false;
  const esperado = Buffer.from(crypto.createHmac('sha256', secret).update(rawBody).digest('base64'));
  const recebido = Buffer.from(assinatura.trim());
  return esperado.length === recebido.length && crypto.timingSafeEqual(esperado, recebido);
}

module.exports = {
  ErroMelhorEnvio, urlAutorizacao, trocarCodigo, renovarToken, dadosDaConta, saldo, listarServicos, cotar,
  adicionarAoCarrinho, comprar, gerar, removerDoCarrinho, consultar, linkDeImpressao, baixarPdf, podeCancelar, cancelar, assinaturaValida,
  logoSegura,
  SERVICOS_COM_AGENCIA,
  _internos: { lerCotacao, logoSegura, mensagemDoErro, urlDeArquivoSegura, acharUrl, exigeAgencia },
};
