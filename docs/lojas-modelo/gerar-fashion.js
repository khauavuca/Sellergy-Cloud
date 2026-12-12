// Dados de demonstracao da conta Fashion (5 meses de historia).
// Roda DENTRO do container do backend:  MODO=simular|gravar|desfazer node -
//   simular  -> monta tudo em memoria e mostra os totais (nao grava nada)
//   gravar   -> grava numa transacao so
//   desfazer -> apaga so o que este script criou e devolve o estoque
// Tudo o que o script cria tem id comecando com "de300000".
// Ninguem aqui tem telefone: o bot nao tem pra quem mandar lembrete.
const prisma = require('./src/prisma');
const crypto = require('crypto');

const MODO = process.env.MODO || 'simular';
const SLUG = 'fashion';
const PRE = 'de300000';
const novoId = () => PRE + crypto.randomUUID().slice(8);
const demo = { startsWith: PRE };

// ---------- acaso com semente (o mesmo resultado toda vez) ----------
let semente = 20261210;
const rnd = () => {
  semente |= 0; semente = (semente + 0x6D2B79F5) | 0;
  let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const entre = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const um = (lista) => lista[Math.floor(rnd() * lista.length)];
const pesado = (itens, peso) => {
  const total = itens.reduce((s, i) => s + peso(i), 0);
  let r = rnd() * total;
  for (const i of itens) { r -= peso(i); if (r <= 0) return i; }
  return itens[itens.length - 1];
};
const poisson = (media) => {
  const L = Math.exp(-media); let k = 0; let p = 1;
  do { k += 1; p *= rnd(); } while (p > L);
  return k - 1;
};
const r2 = (n) => Math.round(n * 100) / 100;

// ---------- datas (horario de Brasilia = UTC-3) ----------
const brt = (ano, mes, dia, h = 12, min = 0) => new Date(Date.UTC(ano, mes - 1, dia, h + 3, min));
const INICIO = [2026, 7, 10];
const FIM = [2026, 12, 9]; // ontem
const FUTURO_ATE = [2026, 12, 23];
const diaUTC = ([a, m, d]) => Date.UTC(a, m - 1, d);
const chave = (t) => new Date(t).toISOString().slice(0, 10);
const partes = (t) => { const d = new Date(t); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]; };
const noDia = (t, h, min = 0) => { const [a, m, d] = partes(t); return brt(a, m, d, h, min); };
const competencia = (data) => new Date(data.getTime() - 3 * 3600e3).toISOString().slice(0, 7);
const DIA = 86400e3;

const FERIADOS = new Set(['2026-09-07', '2026-10-12', '2026-11-02']);
const fatorDoDia = (t) => {
  const k = chave(t);
  const sem = new Date(t).getUTCDay();
  if (sem === 0 || FERIADOS.has(k)) return 0;
  const progresso = (t - diaUTC(INICIO)) / (diaUTC(FIM) - diaUTC(INICIO));
  let f = 0.6 + 0.4 * progresso;
  f *= [0, 0.8, 0.85, 0.95, 1, 1.25, 1.5][sem];
  if (k >= '2026-09-14' && k <= '2026-09-19') f *= 0.3; // semana fraca
  if (k >= '2026-11-23' && k <= '2026-11-28') f *= 2.0; // semana da Black Friday
  if (k === '2026-11-27') f *= 1.6;
  return f;
};

const NOMES = ['Ana', 'Beatriz', 'Camila', 'Daniela', 'Eduarda', 'Fernanda', 'Gabriela', 'Helena', 'Isabela', 'Juliana', 'Karina', 'Larissa', 'Mariana', 'Natália', 'Olívia', 'Patrícia', 'Rafaela', 'Sabrina', 'Tatiane', 'Vanessa', 'Yasmin', 'Aline', 'Bruna', 'Carolina', 'Débora', 'Elaine', 'Flávia', 'Giovana', 'Heloísa', 'Ingrid', 'Jéssica', 'Letícia', 'Michele', 'Nicole', 'Priscila', 'Renata', 'Simone', 'Thaís', 'Viviane', 'Luana', 'Marcos', 'Rodrigo', 'Felipe', 'Gustavo'];
const SOBRENOMES = ['Silva', 'Santos', 'Oliveira', 'Souza', 'Rodrigues', 'Ferreira', 'Alves', 'Pereira', 'Lima', 'Gomes', 'Costa', 'Ribeiro', 'Martins', 'Carvalho', 'Almeida', 'Lopes', 'Soares', 'Fernandes', 'Vieira', 'Barbosa', 'Rocha', 'Dias', 'Nascimento', 'Andrade', 'Moreira', 'Nunes', 'Marques', 'Machado', 'Mendes', 'Freitas', 'Cardoso', 'Ramos', 'Teixeira', 'Araújo', 'Cavalcanti', 'Moraes'];
const ORIGENS = ['WhatsApp', 'WhatsApp', 'Instagram', 'Instagram', 'Indicação', 'Loja', 'Link da agenda'];
const MOTIVOS_CANCELA = ['Cliente desistiu da compra', 'Produto com defeito', 'Tamanho errado, cliente trocou', 'Venda lançada em duplicidade', 'Pagamento não aprovado'];
const MOTIVOS_AGENDA = ['Cliente desmarcou', 'Cliente não compareceu', 'Cliente não compareceu', 'Remarcado para outro dia', 'Profissional indisponível'];
const POPULARIDADE = { 'Manicure com Esmaltação': 5, 'Corte Feminino': 4, 'Escova Modelada': 4, 'Esmaltação em Gel': 3.5, 'Unhas Decoradas': 2.5, 'Limpeza de Pele Profunda': 1.6, 'Máscara Hidratante Facial': 1.4, 'Massagem Relaxante': 1.6, 'Massagem com Pedras Quentes': 1, 'Maquiagem para Eventos': 1.3 };

async function desfazer(clienteId) {
  const movs = await prisma.movimentacaoEstoque.groupBy({
    by: ['variacaoId'], _sum: { quantidade: true },
    where: { id: demo, NOT: { variacaoId: demo }, variacao: { produto: { clienteId, tipo: 'FISICO' } } },
  });
  const porLead = { leadId: demo };
  const ops = [
    ...movs.filter((m) => m._sum.quantidade).map((m) => prisma.variacaoProduto.update({ where: { id: m.variacaoId }, data: { estoqueAtual: { decrement: m._sum.quantidade } } })),
    prisma.comissao.deleteMany({ where: { clienteId, OR: [{ id: demo }, { especialistaId: demo }, { vendaId: demo }, { agendamentoId: demo }] } }),
    prisma.devolucao.deleteMany({ where: { clienteId, OR: [{ id: demo }, porLead, { vendaId: demo }, { variacaoId: demo }] } }),
    prisma.movimentacaoEstoque.deleteMany({ where: { OR: [{ id: demo }, { vendaId: demo }, { variacaoId: demo }, { venda: porLead }] } }),
    prisma.lancamentoFinanceiro.deleteMany({ where: { clienteId, OR: [{ id: demo }, porLead, { vendaId: demo }] } }),
    prisma.venda.deleteMany({ where: { clienteId, OR: [{ id: demo }, porLead, { agendamentoId: demo }] } }),
    prisma.agendamento.deleteMany({ where: { clienteId, OR: [{ id: demo }, porLead, { especialistaId: demo }] } }),
    prisma.sessaoCaixa.deleteMany({ where: { clienteId, id: demo } }),
    prisma.contaPagar.deleteMany({ where: { clienteId, id: demo } }),
    prisma.especialista.deleteMany({ where: { clienteId, id: demo } }),
    prisma.historicoLead.deleteMany({ where: porLead }),
    prisma.lead.deleteMany({ where: { clienteId, id: demo } }),
    prisma.produto.deleteMany({ where: { clienteId, id: demo } }),
    prisma.categoriaFinanceira.deleteMany({ where: { clienteId, id: demo } }),
    prisma.relatorioMensal.deleteMany({ where: { clienteId, geradoPor: 'DEMO' } }),
  ];
  const r = await prisma.$transaction(ops);
  console.log('DESFEITO', JSON.stringify(r.slice(movs.filter((m) => m._sum.quantidade).length).map((x) => x.count)));
}

async function main() {
  const cliente = await prisma.cliente.findFirst({ where: { slugPublico: SLUG }, select: { id: true, nome: true } });
  if (!cliente) throw new Error('conta nao encontrada');
  const clienteId = cliente.id;
  if (MODO === 'desfazer') return desfazer(clienteId);

  if (await prisma.lead.count({ where: { clienteId, id: demo } })) throw new Error('ja existem dados de demonstracao nesta conta (rode MODO=desfazer antes)');

  const [produtos, categorias, etapas, especialistasReais, usuario, maxVenda, primeiraSessao] = await Promise.all([
    prisma.produto.findMany({ where: { clienteId, visibilidade: 'ATIVO' }, include: { variacoes: true } }),
    prisma.categoriaFinanceira.findMany({ where: { clienteId } }),
    prisma.etapaLead.findMany({ where: { clienteId } }),
    prisma.especialista.findMany({ where: { clienteId, ativo: true }, include: { servicos: true } }),
    prisma.usuario.findFirst({ where: { clienteId, perfil: 'CLIENT' }, select: { id: true, nome: true } }),
    prisma.venda.aggregate({ where: { clienteId }, _max: { numero: true } }),
    prisma.sessaoCaixa.findFirst({ where: { clienteId }, orderBy: { abertaEm: 'asc' }, select: { abertaEm: true } }),
  ]);
  const cat = (nome) => categorias.find((c) => c.nome === nome)?.id || null;
  const etapa = (slug) => etapas.find((e) => e.slug === slug)?.id || null;
  // Dias que ja tem caixa de verdade: as vendas geradas ficam sem caixa, pra nao mexer nos fechamentos reais.
  const corteCaixa = primeiraSessao ? chave(primeiraSessao.abertaEm.getTime() - 3 * 3600e3) : '9999';

  const out = { categorias: [], especialistas: [], espServicos: [], produtos: [], variacoes: [], leads: [], contas: [], sessoes: [], agendamentos: [], vendas: [], lancamentos: [], movs: [], devolucoes: [], comissoes: [] };
  const criadoNoInicio = brt(...INICIO, 8, 30);

  // ---------- categorias de despesa que faltam ----------
  const novaCat = (nome, subTipo) => { const c = { id: novoId(), clienteId, nome, tipo: 'DESPESA', uso: 'DESPESA', subTipo }; out.categorias.push(c); return c.id; };
  const catFixas = cat('Despesas fixas');
  const catFornecedores = novaCat('Fornecedores', 'VARIAVEL');
  const catMarketing = novaCat('Marketing', 'VARIAVEL');
  const catComissoes = novaCat('Comissões', 'VARIAVEL');
  const catManutencao = novaCat('Manutenção', 'VARIAVEL');

  // ---------- profissionais ----------
  const servicos = produtos.filter((p) => p.tipo === 'SERVICO' && p.variacoes.length);
  const fisicos = produtos.filter((p) => p.tipo === 'FISICO' && p.variacoes.length);
  const nomeCat = (p) => categorias.find((c) => c.id === p.categoriaId)?.nome || '';
  const profissionais = especialistasReais.map((e) => ({ id: e.id, nome: e.nome, pctServico: e.comissaoServicoPct || 0, pctProduto: e.comissaoProdutoPct || 0, fixa: e.comissaoFixa || 0, servicos: servicos.filter((s) => e.servicos.some((x) => x.produtoId === s.id)), peso: 0.3 }));
  for (const [nome, cats, pct] of [['Ana Beatriz', ['Cabelo', 'Maquiagem'], 40], ['Carla Mendes', ['Unhas', 'Estética Facial', 'Massagem'], 35]]) {
    const e = { id: novoId(), clienteId, nome, ativo: true, comissaoServicoPct: pct, comissaoProdutoPct: 5, criadoEm: criadoNoInicio, atualizadoEm: criadoNoInicio };
    out.especialistas.push(e);
    const meus = servicos.filter((s) => cats.includes(nomeCat(s)));
    for (const s of meus) out.espServicos.push({ id: novoId(), especialistaId: e.id, produtoId: s.id, criadoEm: criadoNoInicio });
    profissionais.push({ id: e.id, nome, pctServico: pct, pctProduto: 5, fixa: 0, servicos: meus, peso: 0.35 });
  }
  const profAtivos = profissionais.filter((p) => p.servicos.length);

  // ---------- pecas de aluguel (pra ter devolucao) ----------
  const aluguel = [];
  for (const [nome, preco] of [['Vestido de Festa Longo (aluguel)', 180], ['Vestido Midi de Paetê (aluguel)', 150]]) {
    const p = { id: novoId(), clienteId, categoriaId: cat('Roupas'), nome, descricao: 'Peça para aluguel. Devolução em 3 dias.', tipo: 'FISICO', visibilidade: 'ATIVO', temDevolucao: true, diasParaDevolucaoPadrao: 3, criadoEm: criadoNoInicio, atualizadoEm: criadoNoInicio };
    out.produtos.push(p);
    for (const tam of ['P', 'M', 'G']) {
      const v = { id: novoId(), produtoId: p.id, nome: tam, preco, precoCusto: 0, estoqueAtual: 3, estoqueMinimo: 1, criadoEm: criadoNoInicio, atualizadoEm: criadoNoInicio };
      out.variacoes.push(v);
      aluguel.push({ variacao: v, produto: p, fora: 0 });
    }
  }

  // ---------- clientes ----------
  const usados = new Set();
  const dias = [];
  for (let t = diaUTC(INICIO); t <= diaUTC(FIM); t += DIA) if (fatorDoDia(t) > 0) dias.push(t);
  const leads = [];
  for (let i = 0; i < 185; i += 1) {
    let nome;
    do { nome = `${um(NOMES)} ${um(SOBRENOMES)}`; } while (usados.has(nome));
    usados.add(nome);
    const t = i < 30 ? dias[entre(0, 2)] : pesado(dias, fatorDoDia);
    const criadoEm = noDia(t, entre(9, 17), entre(0, 59));
    leads.push({ id: novoId(), nome, criadoEm, prospecto: i >= 160, peso: 0.3 + rnd() * rnd() * 5, ultimo: criadoEm, compras: 0 });
  }
  const clienteDoDia = (quando) => {
    const aptos = leads.filter((l) => !l.prospecto && l.criadoEm <= quando);
    return aptos.length ? pesado(aptos, (l) => l.peso) : null;
  };
  const tocou = (lead, quando) => { if (lead && quando > lead.ultimo) lead.ultimo = quando; };

  // ---------- o dia a dia ----------
  const eventos = []; // vendas, em ordem de hora, pra numerar depois
  const vendidoNoMes = new Map(); // variacaoId|YYYY-MM -> qtd
  const custoDe = (v, p) => r2(v.preco * (0.38 + ((p.nome.length * 7) % 18) / 100));
  const metodo = () => pesado(['PIX', 'CREDITO', 'DEBITO', 'DINHEIRO'], (m) => ({ PIX: 45, CREDITO: 25, DEBITO: 15, DINHEIRO: 15 })[m]);
  const sessaoDoDia = new Map();
  let alugueisPendentes = 0;

  const marcarAgendamentos = (t, quantos, futuro) => {
    const ocupado = new Map(profAtivos.map((p) => [p.id, []]));
    for (let i = 0; i < quantos; i += 1) {
      const prof = pesado(profAtivos, (p) => p.peso);
      const s = pesado(prof.servicos, (x) => POPULARIDADE[x.nome] || 1);
      const v = s.variacoes[0];
      const dur = v.duracaoMin || 60;
      let ini = null;
      for (let tent = 0; tent < 12 && ini === null; tent += 1) {
        const m = 8 * 60 + entre(0, (10 * 60 - dur) / 15) * 15;
        if (!ocupado.get(prof.id).some(([a, b]) => m < b && m + dur > a)) ini = m;
      }
      if (ini === null) continue;
      ocupado.get(prof.id).push([ini, ini + dur]);
      const data = noDia(t, Math.floor(ini / 60), ini % 60);
      const fim = new Date(data.getTime() + dur * 60e3);
      const lead = rnd() < 0.88 ? clienteDoDia(data) : null;
      const marcadoEm = new Date(Math.max(criadoNoInicio.getTime(), data.getTime() - entre(1, 9) * DIA + entre(-3, 3) * 3600e3));
      const sorte = rnd();
      let status = 'COMPLETED';
      if (futuro) status = sorte < 0.6 ? 'CONFIRMED' : 'PENDING';
      else if (sorte < 0.11) status = 'CANCELED';
      else if (chave(t) >= '2026-12-07' && sorte < 0.2) status = 'CONFIRMED'; // ficou sem concluir
      const criadoEm = futuro ? new Date(Math.min(marcadoEm.getTime(), brt(...FIM, 18).getTime() - entre(1, 96) * 3600e3)) : marcadoEm;
      const ag = {
        id: novoId(), clienteId, leadId: lead?.id || null, nomeCliente: lead?.nome || `${um(NOMES)} ${um(SOBRENOMES)}`, telefoneCliente: null,
        duracao: dur, origem: pesado(['MANUAL', 'AI', 'LINK_PUBLICO'], (o) => ({ MANUAL: 45, AI: 30, LINK_PUBLICO: 25 })[o]), data, servico: s.nome, preco: v.preco,
        status, observacoes: status === 'CANCELED' ? um(MOTIVOS_AGENDA) : null, especialistaId: prof.id, criadoEm, atualizadoEm: status === 'COMPLETED' ? fim : criadoEm,
        confirmadoEm: status === 'CONFIRMED' || (status === 'COMPLETED' && rnd() < 0.7) ? new Date(criadoEm.getTime() + entre(5, 600) * 60e3) : null,
      };
      out.agendamentos.push(ag);
      tocou(lead, criadoEm);
      if (status === 'COMPLETED') {
        eventos.push({ tipo: 'servico', quando: fim, t, lead, ag, prof, valor: v.preco, categoriaId: s.categoriaId, metodo: metodo() });
        tocou(lead, fim);
      }
    }
  };

  for (const t of dias) {
    const f = fatorDoDia(t);
    const k = chave(t);
    if (k < corteCaixa) {
      sessaoDoDia.set(k, { id: novoId(), clienteId, fundoCaixa: 200, usuarioAbriuId: usuario?.id || null, usuarioAbriuNome: usuario?.nome || null, usuarioFechouId: usuario?.id || null, usuarioFechouNome: usuario?.nome || null, abertaEm: noDia(t, 7, entre(45, 59)), fechadaEm: noDia(t, 18, entre(5, 40)), status: 'FECHADA', origem: 'MANUAL', total: 0 });
    }
    // produtos
    const nVendas = poisson(4.2 * f) + (k === '2026-10-24' ? 1 : 0);
    for (let i = 0; i < nVendas; i += 1) {
      const quando = noDia(t, entre(9, 17), entre(0, 59));
      const gigante = k === '2026-10-24' && i === 0;
      const nItens = gigante ? 9 : pesado([1, 2, 3], (n) => [0, 60, 30, 10][n]);
      const itens = [];
      for (let j = 0; j < nItens; j += 1) {
        const p = um(fisicos); const v = um(p.variacoes);
        const ja = itens.find((x) => x.v.id === v.id);
        if (ja) ja.qtd += 1; else itens.push({ p, v, qtd: gigante ? entre(1, 3) : 1 });
      }
      const lead = gigante || rnd() < 0.7 ? clienteDoDia(quando) : null;
      const vendedora = rnd() < 0.35 ? um(profissionais) : null;
      eventos.push({ tipo: 'produto', quando, t, lead, itens, metodo: gigante ? 'CREDITO' : metodo(), vendedora, cancelada: !gigante && rnd() < 0.035 });
      tocou(lead, quando);
    }
    // aluguel
    if (rnd() < 0.36 * Math.min(f, 1.4)) {
      const quando = noDia(t, entre(10, 17), entre(0, 59));
      const lead = clienteDoDia(quando);
      if (lead) {
        const peca = um(aluguel);
        const devolver = noDia(t + 3 * DIA, 12);
        const ontem = brt(...FIM, 18);
        let devolvidoEm = null;
        if (devolver < ontem) {
          const atraso = rnd() < 0.22 ? entre(1, 5) : 0;
          devolvidoEm = new Date(devolver.getTime() + atraso * DIA + entre(-4, 5) * 3600e3);
          // 3 pecas que venceram e ainda nao voltaram
          if (k >= '2026-11-24' && alugueisPendentes < 3) { devolvidoEm = null; alugueisPendentes += 1; }
          if (devolvidoEm && devolvidoEm > ontem) devolvidoEm = null;
        }
        eventos.push({ tipo: 'aluguel', quando, t, lead, peca, devolver, devolvidoEm, metodo: metodo(), itens: [{ p: peca.produto, v: peca.variacao, qtd: 1 }] });
        tocou(lead, quando);
      }
    }
    // servicos
    marcarAgendamentos(t, poisson(6.5 * f), false);
  }
  for (let t = diaUTC(FIM) + DIA; t <= diaUTC(FUTURO_ATE); t += DIA) {
    if (new Date(t).getUTCDay() === 0) continue;
    const longe = (t - diaUTC(FIM)) / DIA;
    marcarAgendamentos(t, Math.max(1, poisson(longe <= 3 ? 7 : longe <= 7 ? 4.5 : 2)), true);
  }

  // ---------- vendas numeradas em ordem ----------
  eventos.sort((a, b) => a.quando - b.quando);
  let numero = maxVenda._max.numero || 0;
  const comissaoPorProf = new Map();
  const somaComissao = (profId, comp, valor) => comissaoPorProf.set(`${profId}|${comp}`, r2((comissaoPorProf.get(`${profId}|${comp}`) || 0) + valor));
  for (const e of eventos) {
    numero += 1;
    const k = chave(e.t);
    const sessao = sessaoDoDia.get(k) || null;
    const base = { id: novoId(), clienteId, numero, leadId: e.lead?.id || null, sessaoCaixaId: sessao?.id || null, metodoPagamento: e.metodo, data: e.quando, criadoEm: e.quando, atualizadoEm: e.quando };
    const lanc = (valor, categoriaId, descricao, cancelado) => out.lancamentos.push({
      id: novoId(), clienteId, leadId: e.lead?.id || null, vendaId: base.id, sessaoCaixaId: sessao?.id || null, categoriaId, descricao, valor: r2(valor), tipo: 'RECEITA',
      status: cancelado ? 'CANCELADO' : 'PAGO', metodoPagamento: e.metodo, dataVencimento: e.quando, dataPagamento: e.quando,
      dataCancelamento: cancelado || null, motivoCancelamento: cancelado ? base.motivoCancelamento : null, criadoEm: e.quando, atualizadoEm: cancelado || e.quando,
    });
    if (e.tipo === 'servico') {
      const descricao = `Atendimento: ${e.ag.servico}`;
      out.vendas.push({ ...base, valor: e.valor, descricao, status: 'COMPLETED', agendamentoId: e.ag.id });
      lanc(e.valor, e.categoriaId, `Receita Venda #${numero}: ${descricao}`, null);
      if (sessao) sessao.total += e.valor;
      const com = r2(e.valor * e.prof.pctServico / 100 + e.prof.fixa);
      if (com > 0) {
        const comp = competencia(e.quando);
        out.comissoes.push({ id: novoId(), clienteId, especialistaId: e.prof.id, tipo: 'ATENDIMENTO', agendamentoId: e.ag.id, descricao: e.ag.servico, base: e.valor, valor: com, competencia: comp, criadoEm: e.quando });
        somaComissao(e.prof.id, comp, com);
      }
      continue;
    }
    const valor = r2(e.itens.reduce((s, i) => s + i.v.preco * i.qtd, 0));
    const primeiro = e.itens[0];
    const descricao = e.itens.length === 1 ? `${primeiro.p.nome} (${primeiro.v.nome}) x${primeiro.qtd}` : `${primeiro.p.nome} +${e.itens.length - 1} item(s)`;
    const canceladaEm = e.cancelada ? new Date(e.quando.getTime() + entre(10, 1500) * 60e3) : null;
    if (canceladaEm) base.motivoCancelamento = um(MOTIVOS_CANCELA);
    out.vendas.push({ ...base, valor, descricao, status: canceladaEm ? 'CANCELLED' : 'COMPLETED', dataCancelamento: canceladaEm, canceladaPorId: canceladaEm ? usuario?.id || null : null, especialistaId: e.vendedora?.id || null, atualizadoEm: canceladaEm || e.quando });
    const grupos = new Map();
    for (const it of e.itens) {
      const c = it.p.categoriaId || null;
      if (!grupos.has(c)) grupos.set(c, []);
      grupos.get(c).push(it);
      out.movs.push({ id: novoId(), variacaoId: it.v.id, tipo: 'VENDA', quantidade: -it.qtd, custoUnitario: e.tipo === 'aluguel' ? 0 : custoDe(it.v, it.p), motivo: `Venda #${numero}`, vendaId: base.id, data: e.quando });
      if (canceladaEm) out.movs.push({ id: novoId(), variacaoId: it.v.id, tipo: 'DEVOLUCAO', quantidade: it.qtd, motivo: `Cancelamento da venda #${numero}: ${base.motivoCancelamento}`, vendaId: base.id, data: canceladaEm });
      else if (e.tipo === 'produto') { const km = `${it.v.id}|${competencia(e.quando)}`; vendidoNoMes.set(km, (vendidoNoMes.get(km) || 0) + it.qtd); }
    }
    for (const [c, its] of grupos) lanc(its.reduce((s, i) => s + i.v.preco * i.qtd, 0), c, `Receita Venda #${numero}: ${its.map((i) => `${i.p.nome} (${i.v.nome}) x${i.qtd}`).join(', ')}`, canceladaEm);
    if (sessao && !canceladaEm) sessao.total += valor;
    if (e.tipo === 'aluguel') {
      // Vencida e ainda fora: o aviso ja teria saido. A que vence nos proximos dias fica pro sistema avisar.
      const vencida = !e.devolvidoEm && e.devolver < brt(...FIM, 18);
      out.devolucoes.push({ id: novoId(), clienteId, vendaId: base.id, variacaoId: e.peca.variacao.id, leadId: e.lead.id, quantidade: 1, dataDevolucao: e.devolver, devolvidoEm: e.devolvidoEm, lembreteEnviadoEm: e.devolvidoEm || vencida ? new Date(e.devolver.getTime() - DIA) : null, criadoEm: e.quando, atualizadoEm: e.devolvidoEm || e.quando });
      if (e.devolvidoEm) out.movs.push({ id: novoId(), variacaoId: e.peca.variacao.id, tipo: 'DEVOLUCAO', quantidade: 1, motivo: `Devolução do aluguel (venda #${numero})`, vendaId: base.id, data: e.devolvidoEm });
      else e.peca.fora += 1;
    }
    if (e.vendedora && !canceladaEm && e.vendedora.pctProduto > 0) {
      const com = r2(valor * e.vendedora.pctProduto / 100);
      const comp = competencia(e.quando);
      out.comissoes.push({ id: novoId(), clienteId, especialistaId: e.vendedora.id, tipo: 'PRODUTO', vendaId: base.id, descricao: `Venda #${numero} no caixa`, base: valor, valor: com, competencia: comp, criadoEm: e.quando });
      somaComissao(e.vendedora.id, comp, com);
    }
  }
  for (const a of aluguel) a.variacao.estoqueAtual = Math.max(0, 3 - a.fora);

  // ---------- caixa: fechamento de cada dia ----------
  const DIFERENCAS = { '2026-08-21': [-50, 'Faltou R$ 50 na contagem. Troco dado a mais.'], '2026-10-09': [20, 'Sobrou R$ 20. Venda em dinheiro não lançada.'], '2026-11-27': [-35.5, 'Dia de muito movimento. Diferença na contagem do dinheiro.'] };
  for (const [k, s] of sessaoDoDia) {
    const { total, ...dados } = s;
    const esperado = r2(200 + total);
    const [dif, obs] = DIFERENCAS[k] || [0, null];
    out.sessoes.push({ ...dados, saldoFinalEsperado: esperado, saldoFinalReal: r2(esperado + dif), diferenca: dif, observacaoFechamento: obs });
  }

  // ---------- estoque: reposicao de cada mes ----------
  const hoje = brt(...FIM, 18);
  const despesa = (descricao, valor, categoriaId, venc, { status = 'PAGO', contaPagarId = null, forma = 'PIX' } = {}) => {
    if (venc < criadoNoInicio) return;
    out.lancamentos.push({ id: novoId(), clienteId, categoriaId, descricao, valor: r2(valor), tipo: 'DESPESA', status, metodoPagamento: status === 'PAGO' ? forma : null, dataVencimento: venc, dataPagamento: status === 'PAGO' ? venc : null, contaPagarId, criadoEm: new Date(Math.min(venc.getTime(), hoje.getTime()) - 2 * DIA), atualizadoEm: status === 'PAGO' ? venc : hoje });
  };
  const MESES = [[2026, 7], [2026, 8], [2026, 9], [2026, 10], [2026, 11], [2026, 12]];
  const faltar = new Map(); // deixa 2 itens com o estoque baixo/zerado
  const scarpin36 = fisicos.find((p) => p.nome === 'Scarpin Floral')?.variacoes.find((v) => v.nome === '36');
  const bolsa = fisicos.find((p) => p.nome === 'Bolsa de Mão Vermelha')?.variacoes[0];
  if (scarpin36) faltar.set(scarpin36.id, scarpin36.estoqueAtual);
  if (bolsa) faltar.set(bolsa.id, Math.max(0, bolsa.estoqueAtual - 1));
  for (const [ano, mes] of [...MESES].reverse()) {
    const comp = `${ano}-${String(mes).padStart(2, '0')}`;
    const quando = mes === 7 ? brt(2026, 7, 10, 9, 30) : brt(ano, mes, 2, 9, 30);
    let custoTotal = 0;
    for (const p of fisicos) for (const v of p.variacoes) {
      let qtd = vendidoNoMes.get(`${v.id}|${comp}`) || 0;
      const corta = Math.min(qtd, faltar.get(v.id) || 0);
      if (corta) { qtd -= corta; faltar.set(v.id, faltar.get(v.id) - corta); }
      if (!qtd) continue;
      out.movs.push({ id: novoId(), variacaoId: v.id, tipo: 'COMPRA_FORNECEDOR', quantidade: qtd, custoUnitario: custoDe(v, p), motivo: 'Reposição de estoque', data: quando });
      custoTotal += qtd * custoDe(v, p);
    }
    if (custoTotal) despesa(`Compra de mercadorias (${String(mes).padStart(2, '0')}/${ano})`, custoTotal, catFornecedores, quando, { forma: 'BOLETO' });
  }

  // ---------- contas e despesas ----------
  const conta = (nome, valorPadrao, diaVencimento) => { const c = { id: novoId(), clienteId, nome, valorPadrao, categoriaId: catFixas, periodicidade: 'MENSAL', diaVencimento, ativa: true, criadoEm: criadoNoInicio, atualizadoEm: criadoNoInicio }; out.contas.push(c); return c.id; };
  const cAluguel = conta('Aluguel do ponto', 2800, 5);
  const cEnergia = conta('Energia elétrica', 420, 10);
  const cInternet = conta('Internet', 129.9, 15);
  const cContador = conta('Contador', 450, 20);
  for (const [ano, mes] of MESES) {
    const rot = `${String(mes).padStart(2, '0')}/${ano}`;
    const st = (dia) => (brt(ano, mes, dia) <= hoje ? 'PAGO' : 'PENDENTE');
    despesa(`Aluguel do ponto (${rot})`, 2800, catFixas, brt(ano, mes, 5), { contaPagarId: cAluguel, forma: 'TRANSFERENCIA' });
    despesa(`Pró-labore e ajudante (${rot})`, 3200, catFixas, brt(ano, mes, 5), { forma: 'TRANSFERENCIA' });
    despesa(`Energia elétrica (${rot})`, mes === 10 ? 1040.37 : 380 + entre(0, 8000) / 100, catFixas, brt(ano, mes, 10), { status: st(10), contaPagarId: cEnergia, forma: 'BOLETO' });
    despesa(`Internet (${rot})`, 129.9, catFixas, brt(ano, mes, 15), { status: st(15), contaPagarId: cInternet, forma: 'BOLETO' });
    despesa(`Contador (${rot})`, 450, catFixas, brt(ano, mes, 20), { status: st(20), contaPagarId: cContador });
    despesa(`Anúncios no Instagram (${rot})`, mes === 11 ? 1400 : 250 + entre(0, 35) * 10, catMarketing, brt(ano, mes, 12), { status: st(12), forma: 'CARTAO_CREDITO' });
  }
  despesa('Conserto do ar-condicionado', 680, catManutencao, brt(2026, 9, 22));
  despesa('Sacolas e embalagens personalizadas', 540, catMarketing, brt(2026, 11, 18));
  despesa('Mensalidade da maquininha (12/2026)', 189, catFixas, brt(2026, 12, 3), { status: 'ATRASADO' });

  // ---------- comissoes: meses fechados ja pagos ----------
  const compAtual = competencia(hoje);
  for (const c of out.comissoes) {
    const [a, m] = c.competencia.split('-').map(Number);
    if (c.competencia < compAtual) { c.status = 'PAGA'; c.pagaEm = brt(m === 12 ? a + 1 : a, m === 12 ? 1 : m + 1, 5, 10); } else c.status = 'A_PAGAR';
  }
  const carla = profissionais.find((p) => p.nome === 'Carla Mendes');
  out.comissoes.push({ id: novoId(), clienteId, especialistaId: carla.id, tipo: 'VALE', descricao: 'Vale (adiantamento)', base: 0, valor: -150, competencia: '2026-10', status: 'PAGA', pagaEm: brt(2026, 11, 5, 10), criadoEm: brt(2026, 10, 17, 15) });
  somaComissao(carla.id, '2026-10', -150);
  for (const [k, total] of comissaoPorProf) {
    const [profId, comp] = k.split('|');
    if (comp >= compAtual || total <= 0) continue;
    const [a, m] = comp.split('-').map(Number);
    despesa(`Comissões de ${profissionais.find((p) => p.id === profId).nome} (${String(m).padStart(2, '0')}/${a})`, total, catComissoes, brt(m === 12 ? a + 1 : a, m === 12 ? 1 : m + 1, 5, 10));
  }

  // ---------- clientes: etapa do funil ----------
  const compraram = new Set(out.vendas.filter((v) => v.leadId && v.status === 'COMPLETED').map((v) => v.leadId));
  const FUNIL = [['novo', 22], ['em-contato', 22], ['qualificado', 14], ['em-negociacao', 14], ['proposta-enviada', 10], ['fechado-perdido', 12], ['em-pausa', 6]];
  for (const l of leads) {
    const comprou = compraram.has(l.id);
    const slug = comprou ? 'fechado-ganho' : pesado(FUNIL, (x) => x[1])[0];
    out.leads.push({
      id: l.id, clienteId, etapaId: etapa(slug) || etapa('novo'), nome: l.nome, telefone: null, origem: um(ORIGENS), criadoEm: l.criadoEm, atualizadoEm: l.ultimo, ultimoContato: l.ultimo,
      valor: comprou ? null : entre(8, 60) * 10, prioridade: pesado(['LOW', 'MEDIUM', 'HIGH'], (p) => ({ LOW: 25, MEDIUM: 55, HIGH: 20 })[p]),
      dataNascimento: rnd() < 0.6 ? new Date(Date.UTC(entre(1972, 2004), entre(0, 11), entre(1, 28), 12)) : null,
    });
  }

  // ---------- resumo ----------
  const porMes = {};
  for (const l of out.lancamentos) {
    if (l.status !== 'PAGO') continue;
    const m = competencia(l.dataPagamento);
    porMes[m] = porMes[m] || { receita: 0, despesa: 0 };
    porMes[m][l.tipo === 'RECEITA' ? 'receita' : 'despesa'] += l.valor;
  }
  console.log('CONTA', cliente.nome, clienteId, '| caixa real a partir de', corteCaixa, '| vendas numeradas de', (maxVenda._max.numero || 0) + 1, 'a', numero);
  console.log('TOTAIS', JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length]))));
  console.log('VENDAS', JSON.stringify({ canceladas: out.vendas.filter((v) => v.status === 'CANCELLED').length, servicos: out.vendas.filter((v) => v.agendamentoId).length, maior: Math.max(...out.vendas.map((v) => v.valor)) }));
  console.log('AGENDA', JSON.stringify(out.agendamentos.reduce((s, a) => { const k = a.data > hoje ? `futuro_${a.status}` : a.status; s[k] = (s[k] || 0) + 1; return s; }, {})));
  console.log('DEVOLUCOES', JSON.stringify({ total: out.devolucoes.length, devolvidas: out.devolucoes.filter((d) => d.devolvidoEm).length, atrasadas: out.devolucoes.filter((d) => !d.devolvidoEm && d.dataDevolucao < hoje).length, a_vencer: out.devolucoes.filter((d) => !d.devolvidoEm && d.dataDevolucao >= hoje).length }));
  for (const [m, v] of Object.entries(porMes).sort()) console.log('MES', m, 'receita', r2(v.receita), 'despesa', r2(v.despesa), 'resultado', r2(v.receita - v.despesa));

  // ---------- estoque dos produtos que ja existiam ----------
  const saldoMov = new Map();
  const idsNovos = new Set(out.variacoes.map((v) => v.id));
  for (const m of out.movs) if (!idsNovos.has(m.variacaoId)) saldoMov.set(m.variacaoId, (saldoMov.get(m.variacaoId) || 0) + m.quantidade);
  const ajustes = [...saldoMov].filter(([, q]) => q !== 0);
  console.log('ESTOQUE', JSON.stringify(ajustes.map(([id, q]) => { const v = fisicos.flatMap((p) => p.variacoes.map((x) => ({ ...x, p: p.nome }))).find((x) => x.id === id); return `${v.p} ${v.nome}: ${v.estoqueAtual} -> ${v.estoqueAtual + q}`; })));

  if (MODO !== 'gravar') { console.log('SIMULACAO: nada foi gravado.'); return; }

  await prisma.$transaction([
    prisma.categoriaFinanceira.createMany({ data: out.categorias }),
    prisma.especialista.createMany({ data: out.especialistas }),
    prisma.especialistaServico.createMany({ data: out.espServicos }),
    prisma.produto.createMany({ data: out.produtos }),
    prisma.variacaoProduto.createMany({ data: out.variacoes }),
    prisma.lead.createMany({ data: out.leads }),
    prisma.contaPagar.createMany({ data: out.contas }),
    prisma.sessaoCaixa.createMany({ data: out.sessoes }),
    prisma.agendamento.createMany({ data: out.agendamentos }),
    prisma.venda.createMany({ data: out.vendas }),
    prisma.lancamentoFinanceiro.createMany({ data: out.lancamentos }),
    prisma.movimentacaoEstoque.createMany({ data: out.movs }),
    prisma.devolucao.createMany({ data: out.devolucoes }),
    prisma.comissao.createMany({ data: out.comissoes }),
    ...ajustes.map(([id, q]) => prisma.variacaoProduto.update({ where: { id }, data: { estoqueAtual: { increment: q } } })),
  ], { timeout: 120000 });
  console.log('GRAVADO.');

  // Fechamento dos meses que ja passaram (o de novembro ja existia e e refeito).
  const { gerarSnapshot } = require('./src/jobs/gerarRelatorioMensal');
  for (const mes of [7, 8, 9, 10]) await gerarSnapshot({ clienteId, ano: 2026, mes, geradoPor: 'DEMO' });
  await gerarSnapshot({ clienteId, ano: 2026, mes: 11, geradoPor: 'CRON' });
  console.log('RELATORIOS MENSAIS de 07 a 11 gerados.');
}

main().catch((e) => { console.error('ERRO', e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
