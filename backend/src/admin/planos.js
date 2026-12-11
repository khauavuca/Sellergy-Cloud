// =====================================================================
// PLANOS E PRECOS editaveis pelo admin + cupons da assinatura
// =====================================================================
// Preco mensal e limites ficam em PlanoConfig e sobrepoem o catalogo do
// codigo (planos/catalogo.js). Recursos (o que cada plano libera) NAO sao
// editaveis aqui: mudar recurso e decisao de produto, fica no codigo.
//
// Regra do preco novo: vale pra quem assinar a partir de agora. Quem JA
// assina (ativa, atrasada, suspensa, ou com assinatura no Asaas) e paga o
// preco de tabela ganha o preco antigo gravado em Cliente.mensalidade (o
// mesmo campo do "preco negociado"), entao a proxima fatura nao muda. Isso so
// acontece quando o preco SOBE; quando desce, quem paga tabela passa a pagar o
// novo valor na proxima fatura (gerada localmente). A assinatura recorrente
// no Asaas guarda o proprio valor: mudar la e outro passo (nao automatico).
//
// Cupons: sem modelo proprio no banco, ficam em ConfigPlataforma 'cupons'.
// `ciclos` diz em que cobranca o cupom vale (MENSAL, ANUAL). Meses gratis
// vale SO no anual: a pessoa paga o ano cheio e ganha os meses de acesso no
// fim (ver assinatura/cobranca.js, registrarPeriodoPago).
// Aqui so cadastra/lista/desliga. Pra aplicar no POST /conta/assinar (outra
// frente), ver validarCupomParaAssinatura() abaixo.
// =====================================================================

const prisma = require('../prisma');
const { PLANOS, PLANOS_BASE, LIMITES, ILIMITADO, planosPersonalizados } = require('../planos/catalogo');

const CHAVE_CUPONS = 'cupons';
const STATUS_ASSINANTE = ['AGUARDANDO_PAGAMENTO', 'ATIVA', 'ATRASADA', 'SUSPENSA'];

function limitesParaJson(limites) {
  return Object.fromEntries(Object.entries(limites).map(([k, v]) => [k, v === ILIMITADO ? null : v]));
}

/** Valida { precoMensal, limites } do PUT. */
function validarPlano(corpo) {
  const campos = [];
  const preco = Number(corpo?.precoMensal);
  if (!Number.isFinite(preco) || preco < 1 || preco > 100_000) campos.push('precoMensal');
  const limites = {};
  const entrada = corpo?.limites && typeof corpo.limites === 'object' ? corpo.limites : {};
  for (const chave of LIMITES) {
    const v = entrada[chave];
    if (v === undefined) continue;
    if (v === null) { limites[chave] = null; continue; } // ilimitado
    if (!Number.isInteger(v) || v < 0 || v > 1_000_000) campos.push(`limites.${chave}`);
    else limites[chave] = v;
  }
  if (campos.length) return { erro: 'Confira o preço (a partir de R$ 1,00) e os limites (números inteiros).', campos };
  return { dados: { precoMensal: Math.round(preco * 100) / 100, limites } };
}

async function listarPlanos() {
  const [contagem, linhas] = await Promise.all([
    prisma.cliente.groupBy({ by: ['plano', 'statusAssinatura'], _count: { _all: true } }),
    prisma.planoConfig.findMany(),
  ]);
  const editados = new Set(planosPersonalizados());
  const porCodigo = new Map(linhas.map((l) => [l.codigo, l]));
  return Object.values(PLANOS).map((p) => {
    const clientes = contagem.filter((g) => g.plano === p.codigo);
    const somar = (pred) => clientes.filter(pred).reduce((t, g) => t + g._count._all, 0);
    const base = PLANOS_BASE[p.codigo];
    return {
      codigo: p.codigo,
      nome: p.nome,
      descricao: p.descricao,
      precoMensal: p.precoMensal,
      limites: limitesParaJson(p.limites),
      recursos: { ...p.recursos },
      padrao: { precoMensal: base.precoMensal, limites: limitesParaJson(base.limites) },
      personalizado: editados.has(p.codigo),
      atualizadoEm: porCodigo.get(p.codigo)?.atualizadoEm || null,
      clientes: {
        pagantes: somar((g) => ['ATIVA', 'ATRASADA'].includes(g.statusAssinatura)),
        emTeste: somar((g) => g.statusAssinatura === 'TRIAL'),
        total: somar((g) => g.statusAssinatura !== 'CANCELADA'),
      },
    };
  });
}

/**
 * Grava o preco/limite e protege quem ja assina (preco antigo em
 * Cliente.mensalidade quando o preco sobe). Devolve { mantidos }.
 */
async function salvarPlano(codigo, { precoMensal, limites }, usuarioNome) {
  const anterior = PLANOS[codigo];
  let mantidos = 0;
  await prisma.$transaction(async (tx) => {
    if (precoMensal > anterior.precoMensal) {
      const r = await tx.cliente.updateMany({
        where: {
          plano: codigo,
          mensalidade: { lte: 0 },
          statusAssinatura: { not: 'CANCELADA' },
          OR: [{ statusAssinatura: { in: STATUS_ASSINANTE } }, { asaasAssinaturaId: { not: null } }],
        },
        data: { mensalidade: anterior.precoMensal },
      });
      mantidos = r.count;
    }
    const limitesFinais = { ...limitesParaJson(PLANOS_BASE[codigo].limites), ...limitesParaJson(anterior.limites), ...limites };
    await tx.planoConfig.upsert({
      where: { codigo },
      create: { codigo, precoMensal, limites: limitesFinais, atualizadoPor: usuarioNome || null },
      update: { precoMensal, limites: limitesFinais, atualizadoPor: usuarioNome || null },
    });
  });
  return { mantidos, anterior: { precoMensal: anterior.precoMensal, limites: limitesParaJson(anterior.limites) } };
}

/** Volta o plano ao preco/limite do codigo (mesma regra de quem ja assina). */
async function restaurarPadrao(codigo, usuarioNome) {
  const base = PLANOS_BASE[codigo];
  const r = await salvarPlano(codigo, { precoMensal: base.precoMensal, limites: limitesParaJson(base.limites) }, usuarioNome);
  await prisma.planoConfig.deleteMany({ where: { codigo } });
  return r;
}

// ---------- Cupons ----------

const CODIGO_CUPOM = /^[A-Z0-9]{3,20}$/;
const CICLOS = ['MENSAL', 'ANUAL'];

/** Em que ciclos o cupom vale. Meses gratis: sempre so o anual. */
function ciclosDoCupom(c) {
  if (c?.tipo === 'MESES_GRATIS') return ['ANUAL'];
  const lista = Array.isArray(c?.ciclos) ? c.ciclos.filter((x) => CICLOS.includes(x)) : [];
  return lista.length ? lista : [...CICLOS];
}

function validarCupom(corpo, existentes = []) {
  const campos = [];
  const codigo = typeof corpo?.codigo === 'string' ? corpo.codigo.trim().toUpperCase() : '';
  const tipo = corpo?.tipo;
  const valor = Number(corpo?.valor);
  const duracaoMeses = corpo?.duracaoMeses === null || corpo?.duracaoMeses === undefined || corpo?.duracaoMeses === '' ? null : Number(corpo.duracaoMeses);
  const limiteUsos = corpo?.limiteUsos === null || corpo?.limiteUsos === undefined || corpo?.limiteUsos === '' ? null : Number(corpo.limiteUsos);
  const validoAte = corpo?.validoAte ? new Date(`${corpo.validoAte}T23:59:59`) : null;
  const descricao = typeof corpo?.descricao === 'string' ? corpo.descricao.trim().slice(0, 120) : '';
  const ciclosPedidos = corpo?.ciclos === undefined || corpo?.ciclos === null ? (tipo === 'MESES_GRATIS' ? ['ANUAL'] : [...CICLOS]) : corpo.ciclos;
  if (!CODIGO_CUPOM.test(codigo)) campos.push('codigo');
  if (!Array.isArray(ciclosPedidos) || !ciclosPedidos.length || ciclosPedidos.some((x) => !CICLOS.includes(x))) campos.push('ciclos');
  else if (tipo === 'MESES_GRATIS' && ciclosPedidos.includes('MENSAL')) campos.push('ciclos');
  else if (existentes.some((c) => c.codigo === codigo)) campos.push('codigo');
  if (!['PERCENTUAL', 'MESES_GRATIS'].includes(tipo)) campos.push('tipo');
  // Ate 90%: mensalidade zerada seria lida como "sem desconto" e o Asaas
  // nao cobra menos de R$ 5 (ver MENSALIDADE_MINIMA).
  if (tipo === 'PERCENTUAL' && (!Number.isFinite(valor) || valor < 1 || valor > 90)) campos.push('valor');
  if (tipo === 'MESES_GRATIS' && (!Number.isInteger(valor) || valor < 1 || valor > 12)) campos.push('valor');
  if (duracaoMeses !== null && (!Number.isInteger(duracaoMeses) || duracaoMeses < 1 || duracaoMeses > 36)) campos.push('duracaoMeses');
  if (limiteUsos !== null && (!Number.isInteger(limiteUsos) || limiteUsos < 1 || limiteUsos > 100_000)) campos.push('limiteUsos');
  if (validoAte && (Number.isNaN(validoAte.getTime()) || validoAte < new Date())) campos.push('validoAte');
  if (campos.length) {
    const repetido = campos.includes('codigo') && existentes.some((c) => c.codigo === codigo);
    const soCiclo = campos.length === 1 && campos[0] === 'ciclos';
    const erro = repetido ? 'Já existe um cupom com esse código.'
      : soCiclo && tipo === 'MESES_GRATIS' ? 'Cupom de meses grátis vale só no plano anual.'
        : soCiclo ? 'Escolha em qual cobrança o cupom vale: mensal, anual ou as duas.'
          : 'Confira os campos do cupom.';
    return { erro, campos };
  }
  return {
    cupom: {
      codigo, tipo, valor, descricao: descricao || null,
      duracaoMeses: tipo === 'MESES_GRATIS' ? null : duracaoMeses,
      ciclos: tipo === 'MESES_GRATIS' ? ['ANUAL'] : CICLOS.filter((x) => ciclosPedidos.includes(x)),
      limiteUsos, validoAte: validoAte ? validoAte.toISOString() : null,
      usos: 0, usadoPor: [], ativo: true,
    },
  };
}

async function lerCupons() {
  const linha = await prisma.configPlataforma.findUnique({ where: { chave: CHAVE_CUPONS } });
  return Array.isArray(linha?.valor) ? linha.valor : [];
}

async function gravarCupons(lista) {
  await prisma.configPlataforma.upsert({ where: { chave: CHAVE_CUPONS }, create: { chave: CHAVE_CUPONS, valor: lista }, update: { valor: lista } });
  return lista;
}

// Menor mensalidade que o Asaas aceita cobrar.
const MENSALIDADE_MINIMA = 5;

/**
 * Confere um cupom pra assinatura: { ok, cupom } ou { ok:false, erro }.
 * Codigo fora do formato nem chega a ser procurado. Cada conta usa o mesmo
 * cupom uma vez so (usadoPor), pra ninguem reassinar pra ganhar de novo.
 */
function validarCupomParaAssinatura(cupons, codigo, opcoes = {}) {
  const { agora = new Date(), clienteId = null, ciclo = null } = opcoes instanceof Date ? { agora: opcoes } : opcoes;
  const cod = typeof codigo === 'string' ? codigo.trim().toUpperCase() : '';
  if (!CODIGO_CUPOM.test(cod)) return { ok: false, erro: 'Cupom inválido.' };
  const c = cupons.find((x) => x.codigo === cod);
  if (!c || !c.ativo) return { ok: false, erro: 'Cupom inválido.' };
  if (c.validoAte && new Date(c.validoAte) < agora) return { ok: false, erro: 'Esse cupom venceu.' };
  if (c.limiteUsos && (c.usos || 0) >= c.limiteUsos) return { ok: false, erro: 'Esse cupom já foi usado o máximo de vezes.' };
  if (clienteId && Array.isArray(c.usadoPor) && c.usadoPor.includes(clienteId)) return { ok: false, erro: 'Esse cupom já foi usado nesta conta.' };
  if (ciclo && !ciclosDoCupom(c).includes(ciclo)) {
    return { ok: false, codigo: ciclo === 'MENSAL' ? 'CUPOM_SO_ANUAL' : 'CUPOM_SO_MENSAL', erro: ciclo === 'MENSAL' ? 'Esse cupom vale só para o plano anual.' : 'Esse cupom vale só para o plano mensal.' };
  }
  return { ok: true, cupom: c };
}

/** Mensalidade com desconto de %, nunca abaixo do minimo do Asaas. */
function mensalidadeComCupom(precoMensal, percentual) {
  const p = Math.min(Math.max(Number(percentual) || 0, 0), 90);
  return Math.max(MENSALIDADE_MINIMA, Math.round(precoMensal * (1 - p / 100) * 100) / 100);
}

/**
 * Le e grava a lista de cupons com a linha travada no banco (FOR UPDATE):
 * dois pedidos ao mesmo tempo nao passam do limite de usos nem apagam o
 * contador um do outro (vale tambem pro admin ligando/criando cupom).
 * fn(lista) devolve { lista?: novaLista, resultado }.
 */
async function alterarCupons(fn) {
  return prisma.$transaction(async (tx) => {
    await tx.configPlataforma.upsert({ where: { chave: CHAVE_CUPONS }, create: { chave: CHAVE_CUPONS, valor: [] }, update: {} });
    const [linha] = await tx.$queryRaw`SELECT valor FROM config_plataforma WHERE chave = ${CHAVE_CUPONS} FOR UPDATE`;
    const atual = Array.isArray(linha?.valor) ? linha.valor : [];
    const { lista, resultado } = await fn(atual);
    if (lista) await tx.configPlataforma.update({ where: { chave: CHAVE_CUPONS }, data: { valor: lista } });
    return resultado;
  }, { timeout: 10_000 });
}

/** Reserva 1 uso do cupom pra conta (antes de falar com o Asaas). */
function reservarCupom(codigo, clienteId, { ciclo = null } = {}) {
  return alterarCupons((lista) => {
    const v = validarCupomParaAssinatura(lista, codigo, { clienteId, ciclo });
    if (!v.ok) return { resultado: v };
    const novo = { ...v.cupom, usos: (v.cupom.usos || 0) + 1, usadoPor: [...(v.cupom.usadoPor || []), clienteId] };
    return { lista: lista.map((c) => (c.codigo === novo.codigo ? novo : c)), resultado: { ok: true, cupom: novo } };
  });
}

/** Devolve o uso reservado quando a assinatura falhou. */
function liberarCupom(codigo, clienteId) {
  return alterarCupons((lista) => ({
    lista: lista.map((c) => (c.codigo === codigo && (c.usadoPor || []).includes(clienteId)
      ? { ...c, usos: Math.max(0, (c.usos || 0) - 1), usadoPor: c.usadoPor.filter((id) => id !== clienteId) }
      : c)),
  }));
}

/** O que o cliente pode ver do cupom (sem contador nem quem usou). */
function cupomPublico(c) {
  return { codigo: c.codigo, tipo: c.tipo, valor: c.valor, duracaoMeses: c.duracaoMeses || null, descricao: c.descricao || null, ciclos: ciclosDoCupom(c) };
}

module.exports = {
  CHAVE_CUPONS,
  validarPlano,
  listarPlanos,
  salvarPlano,
  restaurarPadrao,
  validarCupom,
  lerCupons,
  gravarCupons,
  validarCupomParaAssinatura,
  ciclosDoCupom,
  mensalidadeComCupom,
  alterarCupons,
  reservarCupom,
  liberarCupom,
  cupomPublico,
  MENSALIDADE_MINIMA,
};
