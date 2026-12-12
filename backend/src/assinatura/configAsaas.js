// =====================================================================
// CONFIGURACAO DO ASAAS DA PLATAFORMA PELO CRM
// =====================================================================
// A chave do Asaas que cobra a mensalidade do Sellergy vinha so do ambiente
// (ASAAS_PLATAFORMA_*): pra trocar era preciso editar o servidor, e o CRM
// dizia "ligada" sem mostrar de qual conta nem em qual modo.
//
// Agora o admin cola a chave no CRM (Integracoes > Cobranca dos planos). Ela
// fica numa Credencial de plataforma (clienteId null, tipo ASAAS_KEY),
// cifrada como as outras. O que esta salvo no CRM vale mais que o ambiente.
//
// O resto do sistema (asaasPlataforma.js, webhookAsaas.js, subcontaAsaas.js)
// le process.env.ASAAS_PLATAFORMA_*. Em vez de reescrever os tres, a
// configuracao salva e APLICADA nessas variaveis do processo. API e worker
// sao processos separados: cada um recarrega do banco a cada minuto, entao
// uma troca feita no CRM chega ao worker em ate 60 s.
// =====================================================================

const crypto = require('crypto');
const prisma = require('../prisma');
const { fetchComRetentativa } = require('../utils/httpSeguro');

const TIPO = 'ASAAS_KEY';
const NOME = 'Asaas (cobrança dos planos)';
const VARIAVEIS = ['ASAAS_PLATAFORMA_API_KEY', 'ASAAS_PLATAFORMA_AMBIENTE', 'ASAAS_PLATAFORMA_WEBHOOK_TOKEN'];
const BASE = { producao: 'https://api.asaas.com/v3', sandbox: 'https://api-sandbox.asaas.com/v3' };
const EVENTOS = [
  'PAYMENT_CREATED', 'PAYMENT_UPDATED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_REFUNDED', 'PAYMENT_RESTORED',
  // Cartao recusado e contestacao (ver webhookAsaas.js).
  'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS', 'PAYMENT_CHARGEBACK_REQUESTED',
];
const NOME_WEBHOOK = 'Sellergy - mensalidade dos planos';
const INTERVALO_MS = 60_000;

// O que veio do ambiente quando o processo subiu: e pra onde volta se a
// configuracao do CRM for removida.
const DO_AMBIENTE = Object.fromEntries(VARIAVEIS.map((v) => [v, process.env[v]]));

let origem = DO_AMBIENTE.ASAAS_PLATAFORMA_API_KEY ? 'servidor' : 'nenhuma';
let salvoEm = null;
let contaSalva = null;
let relogio = null;

// ---------------------------------------------------------------------
// Puras
// ---------------------------------------------------------------------

/** 'producao' | 'sandbox' pelo prefixo da chave, ou null se nao der pra saber. PURA. */
function ambienteDaChave(chave) {
  const c = String(chave || '');
  if (/^\$aact_prod_/i.test(c)) return 'producao';
  if (/^\$aact_hmlg_/i.test(c)) return 'sandbox';
  return null;
}

/** So o comeco e os 4 ultimos caracteres: nunca devolve a chave inteira. PURA. */
function mascararChave(chave) {
  const c = String(chave || '');
  if (c.length < 12) return c ? '••••' : '';
  const prefixo = (c.match(/^\$aact_(prod|hmlg)_/i) || [''])[0];
  return `${prefixo}••••••••${c.slice(-4)}`;
}

/**
 * Confere o que o admin mandou. PURA.
 * @returns {{ ok:true, apiKey:string, ambiente:string } | { erro:string, campos:string[] }}
 */
function validarEntrada({ apiKey, ambiente } = {}) {
  const chave = String(apiKey || '').trim();
  if (!chave) return { erro: 'Cole a chave de API do Asaas.', campos: ['apiKey'] };
  if (chave.length < 32 || chave.length > 600 || /\s/.test(chave)) {
    return { erro: 'Essa chave não parece completa. Copie de novo no Asaas, sem espaços.', campos: ['apiKey'] };
  }
  if (!['producao', 'sandbox'].includes(ambiente)) return { erro: 'Escolha Teste ou Produção.', campos: ['ambiente'] };
  const daChave = ambienteDaChave(chave);
  if (daChave && daChave !== ambiente) {
    return {
      erro: daChave === 'producao'
        ? 'Essa chave é de produção, mas o ambiente escolhido é Teste. Troque o ambiente para Produção.'
        : 'Essa chave é do ambiente de testes do Asaas, mas o ambiente escolhido é Produção. Troque o ambiente para Teste ou cole a chave de produção.',
      campos: ['apiKey', 'ambiente'],
    };
  }
  return { ok: true, apiKey: chave, ambiente };
}

/** Dados da conta que o Asaas devolve, no nosso formato. PURA. */
function contaDoAsaas(info) {
  if (!info || typeof info !== 'object') return null;
  const nome = String(info.companyName || info.tradingName || info.name || '').trim();
  const documento = String(info.cpfCnpj || '').replace(/\D/g, '');
  if (!nome && !documento) return null;
  return { nome: nome || null, cpfCnpj: documento || null, email: info.email || null };
}

/** Acha, na lista do Asaas, o aviso (webhook) que aponta pro nosso endereco. PURA. */
function acharWebhook(lista, url) {
  const alvo = String(url || '').replace(/\/$/, '');
  return (lista || []).find((w) => String(w?.url || '').split('?')[0].replace(/\/$/, '') === alvo) || null;
}

/** Eventos nossos que o aviso cadastrado nao tem. PURA. */
function eventosFaltando(eventos) {
  const tem = new Set(Array.isArray(eventos) ? eventos : []);
  return EVENTOS.filter((e) => !tem.has(e));
}

/** Corpo do aviso de pagamento que cadastramos no Asaas. PURA. */
function corpoDoWebhook({ url, token, email }) {
  return {
    name: NOME_WEBHOOK,
    url,
    email: email || undefined,
    sendType: 'SEQUENTIALLY',
    enabled: true,
    interrupted: false,
    apiVersion: 3,
    authToken: token,
    events: EVENTOS,
  };
}

// ---------------------------------------------------------------------
// Aplicar no processo
// ---------------------------------------------------------------------

function definir(variavel, valor) {
  if (valor === undefined || valor === null || valor === '') delete process.env[variavel];
  else process.env[variavel] = String(valor);
}

function aplicar(dados) {
  if (dados?.apiKey) {
    definir('ASAAS_PLATAFORMA_API_KEY', dados.apiKey);
    definir('ASAAS_PLATAFORMA_AMBIENTE', dados.ambiente === 'producao' ? 'producao' : 'sandbox');
    definir('ASAAS_PLATAFORMA_WEBHOOK_TOKEN', dados.webhookToken);
    origem = 'crm';
    contaSalva = dados.conta || null;
    return;
  }
  for (const v of VARIAVEIS) definir(v, DO_AMBIENTE[v]);
  origem = DO_AMBIENTE.ASAAS_PLATAFORMA_API_KEY ? 'servidor' : 'nenhuma';
  contaSalva = null;
  salvoEm = null;
}

/** Le do banco e aplica. Falha de leitura mantem o que ja valia. */
async function carregar() {
  // require aqui: credenciais.js valida a chave mestra ao carregar, e este
  // modulo e importado por testes das funcoes puras.
  const { carregarCredencialPlataforma } = require('../credenciais');
  const cred = await carregarCredencialPlataforma(TIPO);
  if (cred?.dados?.apiKey) {
    const linha = await prisma.credencial.findUnique({ where: { id: cred.id }, select: { atualizadoEm: true } });
    salvoEm = linha?.atualizadoEm || null;
  }
  aplicar(cred?.dados || null);
}

/** Chamado no boot da API e do worker: carrega e passa a recarregar sozinho. */
/**
 * Aviso de boot sobre o modo de cobranca dos planos, ja com o que vale de
 * fato (CRM > ambiente). PURA. Null = nada a avisar.
 */
function avisoDeModo({ ambiente, emProducao }) {
  if (!emProducao || ambiente !== 'sandbox') return null;
  return 'Asaas da plataforma em sandbox (teste) em producao: as cobrancas dos planos nao sao reais.';
}

async function iniciar() {
  let leu = true;
  try { await carregar(); } catch (e) { leu = false; console.error('[asaas-plataforma] não deu pra ler a configuração do CRM:', e?.message); }
  if (!relogio) {
    // So no primeiro boot, e so se deu pra ler o CRM (senao o aviso mentiria).
    const aviso = leu ? avisoDeModo({ ambiente: ambienteAtual(), emProducao: process.env.NODE_ENV === 'production' }) : null;
    if (aviso) console.warn(`[ambiente] ${aviso}`);
  }
  if (!relogio) {
    relogio = setInterval(() => { carregar().catch((e) => console.error('[asaas-plataforma] recarga falhou:', e?.message)); }, INTERVALO_MS);
    relogio.unref();
  }
}

// ---------------------------------------------------------------------
// Asaas
// ---------------------------------------------------------------------

class ErroConfigAsaas extends Error {
  constructor(mensagem, status = 422, extra = {}) {
    super(mensagem);
    this.status = status;
    Object.assign(this, extra);
  }
}

async function chamarCom({ apiKey, ambiente }, caminho, { metodo = 'GET', corpo } = {}) {
  let resp;
  try {
    resp = await fetchComRetentativa(`${BASE[ambiente] || BASE.sandbox}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'sellergy-cloud', access_token: apiKey },
      body: corpo ? JSON.stringify(corpo) : undefined,
    }, { timeoutMs: 15_000, tentativas: metodo === 'GET' ? 2 : 1 });
  } catch {
    throw new ErroConfigAsaas('O Asaas não respondeu. Tente de novo em instantes.', 502);
  }
  const texto = await resp.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = null; }
  if (resp.status === 401 || resp.status === 403) {
    throw new ErroConfigAsaas('O Asaas recusou essa chave. Confira se copiou inteira e se o ambiente (Teste ou Produção) está certo.', 422, { campos: ['apiKey'] });
  }
  if (!resp.ok) {
    const msg = json?.errors?.map((e) => e.description).filter(Boolean).join(' ');
    throw new ErroConfigAsaas(msg || `O Asaas respondeu com erro (${resp.status}).`, resp.status >= 500 ? 502 : 422);
  }
  return json;
}

/** Pergunta ao Asaas de quem e a chave. Lanca ErroConfigAsaas se a chave nao serve. */
async function consultarConta(credencial) {
  const info = await chamarCom(credencial, '/myAccount/commercialInfo');
  return contaDoAsaas(info) || { nome: null, cpfCnpj: null, email: null };
}

async function consultarSaldo(credencial) {
  const r = await chamarCom(credencial, '/finance/balance');
  return typeof r?.balance === 'number' ? r.balance : null;
}

const PARTES_APROVACAO = { commercialInfo: 'Dados comerciais', bankAccountInfo: 'Dados bancários', documentation: 'Documentos' };
const NOME_SITUACAO = { APPROVED: 'aprovado', AWAITING_APPROVAL: 'em análise', PENDING: 'falta preencher', REJECTED: 'recusado' };

/** Resume o /myAccount/status do Asaas: aprovada ou o que ainda falta. */
function aprovacaoDaConta(r) {
  if (!r || typeof r !== 'object') return null;
  const pendencias = Object.keys(PARTES_APROVACAO)
    .filter((k) => r[k] && r[k] !== 'APPROVED')
    .map((k) => ({ item: PARTES_APROVACAO[k], situacao: NOME_SITUACAO[r[k]] || String(r[k]).toLowerCase() }));
  return { aprovada: r.general === 'APPROVED', pendencias };
}

function credencialAtual() {
  const apiKey = process.env.ASAAS_PLATAFORMA_API_KEY;
  if (!apiKey) return null;
  return { apiKey, ambiente: process.env.ASAAS_PLATAFORMA_AMBIENTE === 'producao' ? 'producao' : 'sandbox' };
}

/** Quantos clientes tem assinatura ou cadastro criado na conta Asaas atual. */
async function clientesVinculados() {
  return prisma.cliente.count({ where: { OR: [{ asaasAssinaturaId: { not: null } }, { asaasCustomerId: { not: null } }] } });
}

/**
 * Desfaz o que foi criado na conta de teste: os ids nao existem na conta de
 * producao. O plano e o status do cliente ficam como estao.
 */
async function desfazerVinculosDeTeste() {
  const [clientes, faturas] = await prisma.$transaction([
    prisma.cliente.updateMany({
      where: { OR: [{ asaasAssinaturaId: { not: null } }, { asaasCustomerId: { not: null } }] },
      data: { asaasAssinaturaId: null, asaasCustomerId: null },
    }),
    prisma.faturaAssinatura.updateMany({
      where: { cobrancaExternaId: { not: null }, status: { in: ['ABERTA', 'VENCIDA'] } },
      data: { status: 'CANCELADA', linkPagamento: null },
    }),
  ]);
  return { clientes: clientes.count, faturas: faturas.count };
}

/**
 * Salva a chave: confere no Asaas, guarda cifrada e ja passa a valer.
 * @returns {Promise<{ conta:Object, ambiente:string }>}
 */
async function salvar({ apiKey, ambiente, criadoPorId }) {
  const v = validarEntrada({ apiKey, ambiente });
  if (v.erro) throw new ErroConfigAsaas(v.erro, 422, { campos: v.campos });
  const nova = { apiKey: v.apiKey, ambiente: v.ambiente };
  const conta = await consultarConta(nova);

  // Assinaturas e cadastros criados numa conta nao existem na outra: trocar
  // de conta com clientes vinculados deixaria as cobrancas deles quebradas.
  const atual = credencialAtual();
  const mudouDeConta = atual && (atual.ambiente !== nova.ambiente || atual.apiKey !== nova.apiKey);
  // Saindo do teste: os vinculos sao de mentira, entao a troca e livre e eles
  // sao desfeitos depois de salvar (o cliente assina de novo, agora de verdade).
  const saindoDoTeste = Boolean(atual && atual.ambiente === 'sandbox' && nova.ambiente === 'producao');
  if (mudouDeConta && !saindoDoTeste) {
    const vinculados = await clientesVinculados();
    let mesmaConta = false;
    if (vinculados > 0 && atual.ambiente === nova.ambiente) {
      const antiga = await consultarConta(atual).catch(() => null);
      mesmaConta = Boolean(antiga?.cpfCnpj && antiga.cpfCnpj === conta.cpfCnpj);
    }
    if (vinculados > 0 && !mesmaConta) {
      throw new ErroConfigAsaas(
        `${vinculados} cliente(s) já têm assinatura criada na conta atual do Asaas. Trocar de conta agora quebraria a cobrança deles. Fale com o suporte técnico antes de trocar.`,
        409, { codigo: 'ASAAS_CLIENTES_VINCULADOS', vinculados },
      );
    }
  }

  const { carregarCredencialPlataforma, salvarCredencialPlataforma } = require('../credenciais');
  const anterior = await carregarCredencialPlataforma(TIPO).catch(() => null);
  // Mantem o token que ja existe (o aviso cadastrado no Asaas continua
  // valendo); so gera um novo se nunca houve.
  const webhookToken = anterior?.dados?.webhookToken || DO_AMBIENTE.ASAAS_PLATAFORMA_WEBHOOK_TOKEN || crypto.randomBytes(32).toString('hex');
  const dados = { apiKey: nova.apiKey, ambiente: nova.ambiente, webhookToken, conta };
  const linha = await salvarCredencialPlataforma({ tipo: TIPO, nome: NOME, payload: dados, criadoPorId });
  salvoEm = linha.atualizadoEm || new Date();
  aplicar(dados);
  const teste = saindoDoTeste ? await desfazerVinculosDeTeste() : null;
  return { conta, ambiente: nova.ambiente, teste };
}

/** Tira a chave do CRM. Volta a valer a do servidor, se houver. */
async function remover() {
  const vinculados = await clientesVinculados();
  if (vinculados > 0 && !DO_AMBIENTE.ASAAS_PLATAFORMA_API_KEY) {
    throw new ErroConfigAsaas(
      `${vinculados} cliente(s) têm assinatura no Asaas. Desligar agora pararia a cobrança deles.`,
      409, { codigo: 'ASAAS_CLIENTES_VINCULADOS', vinculados },
    );
  }
  await prisma.credencial.deleteMany({ where: { clienteId: null, tipo: TIPO } });
  aplicar(null);
}

/** Endereco que o Asaas chama a cada mudanca de cobranca. */
function urlDoWebhook(baseApi) {
  const base = String(process.env.API_URL_PUBLICA || baseApi || '').replace(/\/$/, '');
  return /^https:\/\//.test(base) ? `${base}/webhooks/assinatura/asaas` : null;
}

/** Cadastra (ou corrige) o aviso de pagamento direto na conta do Asaas. */
async function cadastrarWebhook(baseApi) {
  const cred = credencialAtual();
  if (!cred) throw new ErroConfigAsaas('Salve a chave do Asaas primeiro.', 409);
  const token = process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN;
  if (!token || token.length < 32) throw new ErroConfigAsaas('O token do aviso de pagamento não está configurado. Salve a chave de novo.', 409);
  const url = urlDoWebhook(baseApi);
  if (!url) throw new ErroConfigAsaas('O endereço público da API não está configurado no servidor (API_URL_PUBLICA).', 409);
  const conta = contaSalva || await consultarConta(cred).catch(() => null);
  const corpo = corpoDoWebhook({ url, token, email: conta?.email });
  const lista = await chamarCom(cred, '/webhooks?limit=100');
  const existente = acharWebhook(lista?.data, url);
  if (existente?.id) await chamarCom(cred, `/webhooks/${existente.id}`, { metodo: 'PUT', corpo });
  else await chamarCom(cred, '/webhooks', { metodo: 'POST', corpo });
  return { url, atualizado: Boolean(existente?.id) };
}

/** Tudo o que a tela do CRM mostra. Nunca devolve a chave nem o token. */
async function situacao(baseApi) {
  const cred = credencialAtual();
  const url = urlDoWebhook(baseApi);
  const inicioDoDia = new Date(); inicioDoDia.setHours(0, 0, 0, 0);
  const [ultimo, hoje, vinculados] = await Promise.all([
    prisma.eventoWebhookAssinatura.findFirst({ orderBy: { recebidoEm: 'desc' }, select: { recebidoEm: true, evento: true } }),
    prisma.eventoWebhookAssinatura.count({ where: { recebidoEm: { gte: inicioDoDia } } }),
    clientesVinculados(),
  ]);
  const base = {
    configurada: Boolean(cred),
    origem,
    ambiente: cred?.ambiente || null,
    chave: cred ? mascararChave(cred.apiKey) : null,
    salvoEm,
    clientesVinculados: vinculados,
    conta: null,
    contaErro: null,
    saldo: null,
    // Aprovacao da conta no Asaas e chaves Pix ativas (null = nao deu pra consultar).
    aprovacao: null,
    chavesPix: null,
    webhook: {
      url,
      tokenConfigurado: Boolean(process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN),
      ultimoEm: ultimo?.recebidoEm || null,
      ultimoEvento: ultimo?.evento || null,
      hoje,
      cadastrado: null,
      ativo: null,
      // Eventos que o aviso cadastrado no Asaas ainda nao manda (cadastrar de novo corrige).
      eventosFaltando: null,
    },
  };
  if (!cred) return base;

  // Tres consultas ao vivo; cada uma falha sozinha sem derrubar a tela.
  const [conta, saldo, lista, status, pix] = await Promise.allSettled([
    consultarConta(cred),
    consultarSaldo(cred),
    url ? chamarCom(cred, '/webhooks?limit=100') : Promise.resolve(null),
    chamarCom(cred, '/myAccount/status'),
    chamarCom(cred, '/pix/addressKeys?status=ACTIVE'),
  ]);
  if (status.status === 'fulfilled') base.aprovacao = aprovacaoDaConta(status.value);
  if (pix.status === 'fulfilled') base.chavesPix = Number.isInteger(pix.value?.totalCount) ? pix.value.totalCount : (pix.value?.data || []).length;
  if (conta.status === 'fulfilled') base.conta = conta.value;
  else base.contaErro = conta.reason?.message || 'Não deu pra consultar a conta no Asaas.';
  if (saldo.status === 'fulfilled') base.saldo = saldo.value;
  if (lista.status === 'fulfilled' && lista.value) {
    const w = acharWebhook(lista.value.data, url);
    base.webhook.cadastrado = Boolean(w);
    base.webhook.ativo = w ? Boolean(w.enabled) && !w.interrupted : false;
    base.webhook.eventosFaltando = w ? eventosFaltando(w.events) : null;
  }
  return base;
}

/** 'producao' | 'sandbox' | null (cobranca manual). Pra faixa de aviso do CRM. */
function ambienteAtual() {
  return credencialAtual()?.ambiente || null;
}

module.exports = {
  avisoDeModo,
  iniciar,
  carregar,
  salvar,
  remover,
  situacao,
  consultarConta,
  cadastrarWebhook,
  ambienteAtual,
  ErroConfigAsaas,
  EVENTOS,
  eventosFaltando,
  // puras
  ambienteDaChave,
  mascararChave,
  validarEntrada,
  contaDoAsaas,
  acharWebhook,
  aprovacaoDaConta,
  corpoDoWebhook,
};
