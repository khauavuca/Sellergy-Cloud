// Nucleo de criacao de cobranca — extraido de pagamentos.routes.js pra ser
// reusado pela ferramenta GERAR_COBRANCA_PIX do bot (mesma logica, sem
// duplicar a parte que fala com o PSP).
//
// Modo e ambiente do PSP do tenant (fase 2):
//   - modo 'live' (bate no PSP de verdade) quando PAGAMENTO_LIVE=true; sem
//     isso fica 'fixture' (monta o request mas devolve dado de teste) — o
//     padrao em dev e nos testes;
//   - ambiente (producao x sandbox) vem da credencial (`dados.ambiente`, que a
//     subconta aberta pela plataforma ja grava) e, sem isso, de
//     PAGAMENTO_AMBIENTE_PADRAO; sem nenhum dos dois, live = producao e
//     fixture = homologacao.

const prisma = require('../prisma');
const { carregarCredencialDecifrada } = require('../credenciais');
const { criarProvedor } = require('../adapters/pagamento');
const { resolverPagador, exigeCpfCnpj, cpfCnpjValido } = require('./pagadorCobranca');

/** 'live' so com PAGAMENTO_LIVE=true; qualquer outra coisa = 'fixture'. */
function modoPagamento(env = process.env) {
  return String(env.PAGAMENTO_LIVE || '').trim().toLowerCase() === 'true' ? 'live' : 'fixture';
}

/** Traduz os nomes aceitos pro vocabulario dos adapters: 'producao' | 'homologacao'. */
function normalizarAmbiente(valor) {
  const v = String(valor || '').trim().toLowerCase();
  if (['producao', 'produção', 'production', 'prod'].includes(v)) return 'producao';
  if (['sandbox', 'homologacao', 'homologação', 'teste', 'test', 'dev'].includes(v)) return 'homologacao';
  return null;
}

/** Ambiente efetivo: credencial > PAGAMENTO_AMBIENTE_PADRAO > padrao do modo. */
function ambienteDaCredencial(credencial, env = process.env) {
  return normalizarAmbiente(credencial?.dados?.ambiente)
    || normalizarAmbiente(env.PAGAMENTO_AMBIENTE_PADRAO)
    || (modoPagamento(env) === 'live' ? 'producao' : 'homologacao');
}

/**
 * Webhook de pagamento com o PSP em modo fixture/simulado: a "consulta" do
 * adapter devolve PAGO pra qualquer id, entao aplicar o evento deixaria
 * qualquer POST (a API local fica exposta por tunel) marcar cobranca como paga.
 * Por isso o webhook so aplica status em modo 'live' — a nao ser que o dev
 * ligue explicitamente PAGAMENTO_WEBHOOK_SIMULADO=1 (nunca vale em producao).
 * @returns {boolean} true = pode aplicar o status consultado
 */
function webhookPodeAplicar(modo, env = process.env) {
  if (modo === 'live') return true;
  if (env.NODE_ENV === 'production') return false;
  return String(env.PAGAMENTO_WEBHOOK_SIMULADO || '').trim() === '1';
}

/** Opcoes pro criarProvedor a partir da credencial decifrada. */
function opcoesDoProvedor(credencial, env = process.env) {
  return { credencial, modo: modoPagamento(env), ambiente: ambienteDaCredencial(credencial, env) };
}

/**
 * Monta o provedor do tenant a partir da config + credencial cifrada do cofre.
 * Lanca (com .status) se o tenant nao tem pagamento configurado/ativo — quem
 * chama decide como comunicar isso (HTTP 400 na rota; mensagem de erro pra
 * ferramenta devolver a IA, no caso do bot).
 */
async function provedorDoTenant(clienteId) {
  const config = await prisma.configuracaoPagamento.findUnique({ where: { clienteId } });
  if (!config || !config.ativo) {
    throw Object.assign(new Error('Pagamento nao configurado ou inativo para este tenant.'), { status: 400, codigo: 'PAGAMENTO_NAO_CONFIGURADO' });
  }
  const credencial = await carregarCredencialDecifrada({ credencialId: config.credencialId, clienteId });
  const opcoes = opcoesDoProvedor(credencial);
  // Em modo live, sem chave nao ha como cobrar: falha clara em vez de um 401
  // do PSP la na frente.
  if (opcoes.modo === 'live' && !credencial) {
    throw Object.assign(new Error('O provedor de pagamento esta sem chave de acesso. Conecte a conta de novo.'), { status: 400, codigo: 'PAGAMENTO_SEM_CHAVE' });
  }
  const psp = criarProvedor(config.provedor, opcoes);
  return { config, psp };
}

/**
 * Cria uma Cobranca (Pix ou link) via o adapter do PSP do tenant e persiste.
 * Mesma sequencia da rota POST /pagamentos/cobrancas: cria PENDENTE primeiro
 * (o id dela vira a refExterna que liga de volta), chama o PSP, atualiza com
 * o resultado; se o PSP falhar, cancela a Cobranca em vez de deixar lixo
 * PENDENTE sem QR/link nenhum.
 *
 * @param {{clienteId:string, origem:string, refId?:string|null, valor:number,
 *   metodo?:'PIX'|'LINK', descricao?:string, vencimento?:string,
 *   pagador?:Object, itensPendentes?:Array}} p
 * `itensPendentes` (opcional): carrinho que a ferramenta do bot quer
 * confirmar como Venda quando o Pix for pago — ver services/cobrancaPagamento.js.
 * `pagador` (opcional): { nome?, email?, telefone?, cpfCnpj? } — o Asaas exige
 * CPF/CNPJ de quem paga (ver services/pagadorCobranca.js).
 * `leadId` (opcional): cliente final; completa o pagador com nome/telefone/CPF
 * do lead e, se o CPF veio digitado e o lead nao tinha, grava no lead.
 * `chaveRepeticao` (opcional): chave da tentativa do navegador. Repetir a
 * chamada com a mesma chave devolve a cobranca ja criada (com `repetida:
 * true`) e NAO fala com o provedor de novo.
 */
async function criarCobranca({ clienteId, origem = 'AVULSA', refId = null, valor, metodo = 'PIX', descricao, vencimento, pagador, leadId = null, itensPendentes, soCartao = false, chaveRepeticao = null }) {
  const { config, psp } = await provedorDoTenant(clienteId);

  if (chaveRepeticao) {
    const anterior = await cobrancaDaChave({ clienteId, chaveRepeticao, valor, metodo });
    if (anterior) return anterior;
  }

  // CPF/CNPJ resolvido ANTES de criar a Cobranca: faltando (Asaas), a tela ou
  // o bot pedem o dado sem deixar uma cobranca CANCELADO de lixo pra tras.
  const lead = leadId
    ? await prisma.lead.findFirst({ where: { id: leadId, clienteId }, select: { id: true, nome: true, telefone: true, email: true, cpf: true } })
    : null;
  const { pagador: pagadorFinal, cpfNovoDoLead } = resolverPagador({ provedor: config.provedor, pagador, lead });
  if (cpfNovoDoLead) {
    await prisma.lead.update({ where: { id: lead.id }, data: { cpf: cpfNovoDoLead } })
      .catch((e) => console.error('[pagamento] falha ao gravar CPF no lead', e?.message));
  }

  let cobranca;
  try {
    cobranca = await prisma.cobranca.create({
      data: {
        clienteId, origem, refId, leadId: lead?.id || null, valor, metodo, status: 'PENDENTE', provedor: config.provedor,
        vencimento: vencimento ? new Date(vencimento) : null,
        itensPendentes: itensPendentes || undefined,
        ...(chaveRepeticao ? { chaveRepeticao } : {}),
      },
    });
  } catch (e) {
    // Duas chamadas com a mesma chave ao mesmo tempo: o indice unico deixa
    // so uma gravar. A outra espera a primeira terminar e devolve a dela.
    if (e?.code === 'P2002' && chaveRepeticao) {
      const anterior = await cobrancaDaChave({ clienteId, chaveRepeticao, valor, metodo });
      if (anterior) return anterior;
    }
    throw e;
  }

  let dto;
  try {
    const params = {
      valor, descricao: descricao || `Cobranca ${cobranca.id}`, refExterna: cobranca.id, vencimento, pagador: pagadorFinal, soCartao,
    };
    dto = metodo === 'PIX' ? await psp.criarCobrancaPix(params) : await psp.criarLink(params);
  } catch (errPsp) {
    // Solta a chave: o provedor recusou, entao a mesma tentativa pode tentar de novo.
    await prisma.cobranca.update({ where: { id: cobranca.id }, data: { status: 'CANCELADO', chaveRepeticao: null } });
    throw errPsp;
  }

  const atualizada = await prisma.cobranca.update({
    where: { id: cobranca.id },
    data: {
      provedorCobrancaId: dto.provedorCobrancaId,
      status: dto.status || 'PENDENTE',
      qrCode: dto.qrCode || null,
      linkUrl: dto.linkUrl || null,
      // Vencimento so com o dia (Asaas) vale ate o fim daquele dia no Brasil.
      vencimento: require('../utils/dataSemHora').vencimentoDoProvedor(dto.vencimento || vencimento || null),
    },
  });

  // qrCodeBase64 (imagem do QR) nao e persistido — so devolvido neste retorno.
  return { ...atualizada, qrCodeBase64: dto.qrCodeBase64 || null };
}

// Quanto a segunda chamada espera a primeira falar com o provedor, e a partir
// de quando uma cobranca sem resposta e tratada como abandonada (o processo
// caiu no meio): ai a chave e solta e a tentativa segue.
const ESPERA_REPETICAO_MS = 12000;
const PASSO_REPETICAO_MS = 300;
const ABANDONADA_MS = 2 * 60 * 1000;

/**
 * Cobranca ja criada com esta chave de repeticao, pronta pra devolver.
 * - nao existe -> null (quem chamou cria);
 * - existe e ja voltou do provedor -> ela, com `repetida: true`;
 * - existe mas a primeira chamada ainda esta no provedor -> espera um pouco;
 *   se nao terminar, 409 EM_ANDAMENTO (nunca cria a segunda);
 * - mesma chave com outro valor ou metodo -> 409 (chave reaproveitada por engano).
 */
async function cobrancaDaChave({ clienteId, chaveRepeticao, valor, metodo, esperaMs = ESPERA_REPETICAO_MS, passoMs = PASSO_REPETICAO_MS }) {
  const inicio = Date.now();
  for (;;) {
    const c = await prisma.cobranca.findFirst({ where: { clienteId, chaveRepeticao } });
    if (!c) return null;
    if (Math.round(Number(c.valor) * 100) !== Math.round(Number(valor) * 100) || c.metodo !== metodo) {
      throw Object.assign(new Error('Essa tentativa já gerou uma cobrança diferente. Atualize a tela e tente de novo.'), { status: 409, codigo: 'CHAVE_REPETIDA' });
    }
    const voltouDoProvedor = Boolean(c.provedorCobrancaId) || c.status !== 'PENDENTE';
    if (voltouDoProvedor) {
      // A imagem do QR nao fica guardada: refaz a partir do copia e cola.
      const qrCodeBase64 = c.qrCode ? await require('qrcode').toDataURL(c.qrCode, { margin: 1, width: 280 }).catch(() => null) : null;
      return { ...c, qrCodeBase64, repetida: true };
    }
    if (Date.now() - new Date(c.criadoEm).getTime() > ABANDONADA_MS) {
      const solta = await prisma.cobranca.updateMany({
        where: { id: c.id, clienteId, status: 'PENDENTE', provedorCobrancaId: null },
        data: { status: 'CANCELADO', chaveRepeticao: null },
      });
      if (solta.count === 1) return null;
      continue;
    }
    if (Date.now() - inicio >= esperaMs) {
      throw Object.assign(new Error('Essa cobrança já está sendo gerada. Aguarde alguns segundos.'), { status: 409, codigo: 'EM_ANDAMENTO' });
    }
    await new Promise((ok) => { setTimeout(ok, passoMs); });
  }
}

/**
 * Provedor ativo do tenant e se ele pede CPF/CNPJ de quem paga — pra tela
 * saber se mostra o campo. null quando nao ha pagamento ativo.
 */
async function provedorAtivo(clienteId) {
  const config = await prisma.configuracaoPagamento.findUnique({ where: { clienteId }, select: { provedor: true, ativo: true } });
  if (!config?.ativo) return null;
  return { provedor: config.provedor, exigeCpfCnpj: exigeCpfCnpj(config.provedor) };
}

/**
 * Lead do tenant pelo telefone (compara os ultimos 10 digitos, com ou sem 55),
 * preferindo o que ja tem CPF valido. Usado pra achar o CPF de quem paga o
 * sinal quando o agendamento nao veio ligado a um lead.
 * @returns {Promise<{id:string, cpf:string|null}|null>}
 */
async function leadPorTelefone(clienteId, telefone) {
  const tel = String(telefone || '').replace(/\D/g, '');
  if (tel.length < 10) return null;
  const candidatos = await prisma.lead.findMany({
    // ultimos 4 digitos aparecem juntos mesmo em telefone gravado com mascara;
    // a comparacao exata (ultimos 10) e feita abaixo.
    where: { clienteId, telefone: { contains: tel.slice(-4) } },
    select: { id: true, telefone: true, cpf: true },
    take: 50,
  });
  const mesmos = candidatos.filter((l) => String(l.telefone || '').replace(/\D/g, '').endsWith(tel.slice(-10)));
  const escolhido = mesmos.find((l) => cpfCnpjValido(l.cpf)) || mesmos[0];
  return escolhido ? { id: escolhido.id, cpf: escolhido.cpf || null } : null;
}

module.exports = {
  provedorDoTenant,
  provedorAtivo,
  leadPorTelefone,
  criarCobranca,
  cobrancaDaChave,
  modoPagamento,
  normalizarAmbiente,
  ambienteDaCredencial,
  opcoesDoProvedor,
  webhookPodeAplicar,
};
