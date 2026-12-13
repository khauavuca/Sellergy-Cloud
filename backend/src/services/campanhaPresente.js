// Presente de campanha: desconto ou brinde (produto ou servico cadastrado),
// com limite de vezes por cliente, limite total e validade. Cada contato que
// recebe a campanha ganha um codigo pessoal (CampanhaEnvio.codigo) que vai no
// link (?p=CODIGO). O resgate acontece no pedido da loja ou no agendamento,
// sempre conferido aqui no servidor e so pelo telefone de quem recebeu.

const crypto = require('crypto');
const prisma = require('../prisma');

const MAX_USOS = 50;
const MAX_LIMITE = 100000;
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I/L

const r2 = (n) => Math.round(n * 100) / 100;
const soDigitos = (t) => String(t || '').replace(/\D/g, '');

/** Mesmo telefone, com ou sem 55 e com ou sem o 9 extra. PURA. */
function mesmoTelefone(a, b) {
  const x = soDigitos(a).replace(/^55(?=\d{10,11}$)/, '');
  const y = soDigitos(b).replace(/^55(?=\d{10,11}$)/, '');
  if (!x || !y) return false;
  if (x === y) return true;
  const sem9 = (t) => (t.length === 11 ? t.slice(0, 2) + t.slice(3) : t);
  return sem9(x) === sem9(y);
}

/** Codigo pessoal: primeiro nome + 4 caracteres, ex. MARIA-7K2Q. */
function gerarCodigo(nome) {
  const base = String(nome || '').normalize('NFD').replace(/[^\p{L}]/gu, '').toUpperCase().slice(0, 8) || 'PRESENTE';
  let sufixo = '';
  const bytes = crypto.randomBytes(5);
  for (let i = 0; i < 5; i += 1) sufixo += ALFABETO[bytes[i] % ALFABETO.length];
  return `${base}-${sufixo}`;
}

function normalizarCodigoPresente(c) {
  return String(c || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 30);
}

/**
 * Valida o presente vindo da tela (o brinde ja conferido no banco por quem
 * chama). PURA. Devolve { presente } ou { erro, campos }.
 */
function normalizarPresente(p, { brinde = null, agora = new Date() } = {}) {
  if (!p || typeof p !== 'object') return { presente: null };
  const tipo = p.tipo === 'BRINDE' ? 'BRINDE' : p.tipo === 'DESCONTO' ? 'DESCONTO' : null;
  if (!tipo) return { erro: 'Escolha o tipo do presente: desconto ou brinde.', campos: ['presente.tipo'] };

  const usos = Number.parseInt(p.usosPorCliente, 10);
  if (!(usos >= 1 && usos <= MAX_USOS)) return { erro: `Vezes por cliente: de 1 a ${MAX_USOS}.`, campos: ['presente.usosPorCliente'] };

  let limiteTotal = null;
  if (p.limiteTotal !== undefined && p.limiteTotal !== null && p.limiteTotal !== '') {
    limiteTotal = Number.parseInt(p.limiteTotal, 10);
    if (!(limiteTotal >= 1 && limiteTotal <= MAX_LIMITE)) return { erro: 'Limite da campanha: número maior que zero, ou vazio pra sem limite.', campos: ['presente.limiteTotal'] };
  }

  let validoAte = null;
  if (p.validoAte) {
    const m = String(p.validoAte).match(/^(\d{4})-(\d{2})-(\d{2})/);
    // Vale ate o fim do dia (horario de Brasilia, UTC-3).
    const d = m ? new Date(`${m[1]}-${m[2]}-${m[3]}T23:59:59-03:00`) : null;
    if (!d || Number.isNaN(d.getTime())) return { erro: 'Data de validade inválida.', campos: ['presente.validoAte'] };
    if (d.getTime() < agora.getTime()) return { erro: 'A validade já passou.', campos: ['presente.validoAte'] };
    validoAte = d.toISOString();
  }

  const base = { tipo, usosPorCliente: usos, limiteTotal, validoAte };
  if (tipo === 'DESCONTO') {
    const dt = p.desconto?.tipo === 'VALOR' ? 'VALOR' : 'PERCENTUAL';
    const valor = Number(String(p.desconto?.valor ?? '').replace(',', '.'));
    if (!(valor > 0)) return { erro: 'Informe o valor do desconto.', campos: ['presente.desconto.valor'] };
    if (dt === 'PERCENTUAL' && valor > 100) return { erro: 'Desconto em % vai até 100.', campos: ['presente.desconto.valor'] };
    if (dt === 'VALOR' && valor > 1000000) return { erro: 'Desconto muito alto.', campos: ['presente.desconto.valor'] };
    return { presente: { ...base, desconto: { tipo: dt, valor: r2(valor) } } };
  }
  if (!brinde) return { erro: 'Escolha o produto ou serviço do brinde.', campos: ['presente.brinde'] };
  return { presente: { ...base, brinde } };
}

/** Desconto em reais sobre um valor. PURA. */
function descontoSobre(presente, valor) {
  if (presente?.tipo !== 'DESCONTO' || !(valor > 0)) return 0;
  const d = presente.desconto;
  return r2(Math.min(valor, d.tipo === 'PERCENTUAL' ? valor * (d.valor / 100) : d.valor));
}

/** Frase curta do presente, pra mensagem e telas. PURA. */
function descreverPresente(presente) {
  if (!presente) return '';
  if (presente.tipo === 'BRINDE') return `${presente.brinde?.nome || 'brinde'} grátis`;
  const d = presente.desconto;
  return d.tipo === 'PERCENTUAL' ? `${String(d.valor).replace('.', ',')}% de desconto` : `R$ ${d.valor.toFixed(2).replace('.', ',')} de desconto`;
}

function validadeCurta(presente) {
  if (!presente?.validoAte) return '';
  return new Date(presente.validoAte).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
}

/**
 * Motivo pra nao aceitar o presente agora (ou null). PURA.
 * @param {{presente:Object, usos:number, totalResgates:number, status:string}} x
 */
function motivoRecusa({ presente, usos, totalResgates, agora = new Date() }) {
  if (!presente) return 'Esse código não tem presente.';
  if (presente.validoAte && new Date(presente.validoAte).getTime() < agora.getTime()) return 'Esse presente venceu.';
  if (usos >= presente.usosPorCliente) return 'Você já usou esse presente todas as vezes.';
  if (presente.limiteTotal && totalResgates >= presente.limiteTotal) return 'Os presentes dessa campanha acabaram.';
  return null;
}

async function buscarPorCodigo(clienteId, codigo, cliente = prisma) {
  const c = normalizarCodigoPresente(codigo);
  if (!c) return null;
  const envio = await cliente.campanhaEnvio.findUnique({
    where: { codigo: c },
    include: {
      campanha: { select: { id: true, clienteId: true, presente: true, totalResgates: true, nome: true } },
      lead: { select: { nome: true, telefone: true } },
    },
  });
  if (!envio || envio.campanha.clienteId !== clienteId || !envio.campanha.presente) return null;
  return envio;
}

/** O que a loja/agenda mostra pro cliente (sem dado sensivel). */
async function consultarPresente(clienteId, codigo) {
  const envio = await buscarPorCodigo(clienteId, codigo);
  if (!envio) return { valido: false, motivo: 'Código não encontrado.' };
  return montarConsulta(envio);
}

/** Foto do brinde (produto ou servico) pra mostrar no cartao do presente. */
async function fotoDoBrinde(brinde) {
  if (!brinde?.produtoId) return null;
  const p = await prisma.produto.findUnique({
    where: { id: brinde.produtoId },
    select: { imagemUrl: true, variacoes: { select: { id: true, imagemUrl: true } } },
  }).catch(() => null);
  if (!p) return null;
  return p.variacoes.find((v) => v.id === brinde.variacaoId)?.imagemUrl || p.imagemUrl || p.variacoes.find((v) => v.imagemUrl)?.imagemUrl || null;
}

async function montarConsulta(envio) {
  const presente = envio.campanha.presente;
  const motivo = motivoRecusa({ presente, usos: envio.usos, totalResgates: envio.campanha.totalResgates });
  return {
    valido: !motivo,
    motivo,
    codigo: envio.codigo,
    nome: String(envio.lead?.nome || '').trim().split(/\s+/)[0] || null,
    tipo: presente.tipo,
    descricao: descreverPresente(presente),
    desconto: presente.desconto || null,
    brinde: presente.brinde ? { variacaoId: presente.brinde.variacaoId, produtoId: presente.brinde.produtoId, nome: presente.brinde.nome, tipoProduto: presente.brinde.tipoProduto, imagemUrl: await fotoDoBrinde(presente.brinde) } : null,
    usados: envio.usos,
    limite: presente.usosPorCliente,
    restam: Math.max(0, presente.usosPorCliente - envio.usos),
    validoAte: presente.validoAte,
  };
}

/**
 * Consome 1 uso DENTRO da transacao (tx) do pedido/agendamento. Confere o
 * telefone de quem recebeu, validade e os dois limites com UPDATE condicional
 * (dois pedidos juntos nao passam do limite). Lanca erro com status 422.
 * @returns {Promise<{envio:Object, presente:Object}>}
 */
async function reservarUso(tx, { clienteId, codigo, telefone, origem, agora = new Date() }) {
  const erro = (m) => Object.assign(new Error(m), { status: 422, codigo: 'PRESENTE_INVALIDO', campos: ['presente'] });
  const envio = await buscarPorCodigo(clienteId, codigo, tx);
  if (!envio) throw erro('Código do presente não encontrado.');
  if (!mesmoTelefone(envio.lead?.telefone, telefone)) throw erro('Esse presente é de outro número de WhatsApp. Use o número que recebeu a mensagem.');
  const presente = envio.campanha.presente;
  const motivo = motivoRecusa({ presente, usos: envio.usos, totalResgates: envio.campanha.totalResgates, agora });
  if (motivo) throw erro(motivo);
  if (presente.tipo === 'BRINDE') {
    const ehServico = presente.brinde?.tipoProduto === 'SERVICO';
    if (origem === 'LOJA' && ehServico) throw erro('Esse brinde é um serviço: resgate na agenda.');
    if (origem === 'AGENDA' && !ehServico) throw erro('Esse brinde é um produto: resgate na loja.');
  }

  const u = await tx.campanhaEnvio.updateMany({ where: { id: envio.id, usos: { lt: presente.usosPorCliente } }, data: { usos: { increment: 1 } } });
  if (u.count !== 1) throw erro('Você já usou esse presente todas as vezes.');
  const c = await tx.campanha.updateMany({
    where: { id: envio.campanha.id, ...(presente.limiteTotal ? { totalResgates: { lt: presente.limiteTotal } } : {}) },
    data: { totalResgates: { increment: 1 } },
  });
  if (c.count !== 1) throw erro('Os presentes dessa campanha acabaram.');
  return { envio, presente };
}

async function registrarResgate(tx, { clienteId, envio, origem, pedidoId = null, agendamentoId = null, valorDesconto = 0 }) {
  await tx.campanhaResgate.create({
    data: { clienteId, campanhaId: envio.campanha.id, envioId: envio.id, origem, pedidoId, agendamentoId, valorDesconto },
  });
}

/**
 * Presentes que valem agora pro cliente logado nesta loja/agenda (pelo
 * telefone da conta), sem precisar do link da campanha. Mais novos primeiro.
 */
async function presentesDoTelefone(clienteId, telefone) {
  const tel = soDigitos(telefone);
  if (!tel) return [];
  const envios = await prisma.campanhaEnvio.findMany({
    where: { codigo: { not: null }, campanha: { clienteId, presente: { not: null } } },
    include: {
      campanha: { select: { id: true, clienteId: true, presente: true, totalResgates: true, nome: true } },
      lead: { select: { nome: true, telefone: true } },
    },
    orderBy: { criadoEm: 'desc' },
    take: 200,
  });
  const meus = envios.filter((e) => mesmoTelefone(e.lead?.telefone, tel));
  const lista = [];
  for (const e of meus.slice(0, 10)) {
    const c = await montarConsulta(e);
    if (c.valido) lista.push(c);
  }
  return lista;
}

module.exports = {
  presentesDoTelefone,
  gerarCodigo, normalizarCodigoPresente, normalizarPresente, descontoSobre, descreverPresente, validadeCurta,
  motivoRecusa, mesmoTelefone, consultarPresente, reservarUso, registrarResgate,
};
