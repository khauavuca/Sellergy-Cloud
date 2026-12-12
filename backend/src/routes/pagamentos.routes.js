// Pagamentos (PSP) — Frente 2. Fiacao sobre a camada de adapters
// (adapters/pagamento): config do provedor por tenant + ciclo de vida da
// Cobranca (criar Pix/link, listar, sincronizar status). A confirmacao
// automatica chega pelo webhook (webhooks.routes.js -> cobrancaPagamento).
//
// Gating: modulo PAGAMENTOS + papel privilegiado (dono/admin). Dinheiro e
// sensivel — fora da matriz de colaborador por enquanto (ver permissoes).
// Ref: docs/erp-arquitetura-e-operacao.md §4. Models: Cobranca / ConfiguracaoPagamento.

const express = require('express');
const { lerDinheiro } = require('../utils/numero');
const prisma = require('../prisma');
const middlewareAutenticacao = require('../middlewares/auth.middleware');
const {
  requerModuloLiberado,
  requerPapelPrivilegiado,
} = require('../middlewares/permissoes.middleware');
const {
  PROVEDORES,
  TIPO_CREDENCIAL_POR_PROVEDOR,
} = require('../adapters/pagamento');
const { aplicarStatusCobranca, CAMPOS_COBRANCA } = require('../services/cobrancaPagamento');
const { provedorDoTenant, criarCobranca } = require('../services/pagamentoService');
const { exigeCpfCnpj } = require('../services/pagadorCobranca');
const chaveDoCliente = require('../pagamentos/chaveDoCliente');

const roteador = express.Router();
roteador.use(middlewareAutenticacao);
roteador.use(requerModuloLiberado('PAGAMENTOS'));
roteador.use(requerPapelPrivilegiado);

const METODOS = ['PIX', 'LINK'];
const ORIGENS = ['VENDA', 'AGENDAMENTO', 'AVULSA'];

// --- Configuracao do provedor (1 por tenant) ---

// GET /pagamentos/config -> config atual (sem expor a credencial em si).
roteador.get('/config', async (req, res) => {
  try {
    const config = await prisma.configuracaoPagamento.findUnique({
      where: { clienteId: req.usuario.clienteId },
      select: { provedor: true, credencialId: true, ativo: true, atualizadoEm: true },
    });
    // exigeCpfCnpj: a tela de Nova cobranca mostra o campo CPF/CNPJ (Asaas).
    // Quais provedores ja tem chave guardada (a tela mostra "chave salva" sem o segredo).
    // chavesMascaradas: so o comeco e o fim de cada chave, pra tela mostrar qual esta salva.
    const chavesMascaradas = await chaveDoCliente.chavesMascaradas(req.usuario.clienteId);
    const provedoresComChave = PROVEDORES.filter((p) => chavesMascaradas[p]);
    if (!config) return res.json({ provedor: null, credencialId: null, ativo: false, provedoresComChave, chavesMascaradas });
    const cartao = await require('../services/pagamentoCartao').opcoesCartao(req.usuario.clienteId).catch(() => null);
    res.json({ ...config, exigeCpfCnpj: exigeCpfCnpj(config.provedor), provedoresComChave, chavesMascaradas, cartaoNaPagina: cartao?.modo === 'embutido' });
  } catch (e) {
    console.error('[pagamentos/config get]', e);
    res.status(500).json({ erro: 'Erro ao carregar configuracao de pagamento.' });
  }
});

// PUT /pagamentos/config -> escolhe provedor + credencial (referencia do cofre).
roteador.put('/config', async (req, res) => {
  try {
    const clienteId = req.usuario.clienteId;
    const { provedor, ativo, chave, segredoWebhook, chavePublica } = req.body || {};
    let { credencialId } = req.body || {};

    if (!PROVEDORES.includes(provedor)) {
      return res.status(400).json({ erro: `Provedor invalido. Use: ${PROVEDORES.join(', ')}.` });
    }
    // Chave colada pelo proprio dono: confere no provedor e grava no cofre.
    let contaProvedor = null;
    const { chavePublicaValida } = require('../services/pagamentoCartao');
    const publicaNova = typeof chavePublica === 'string' && chavePublica.trim() ? chavePublica.trim() : null;
    if (publicaNova && !chavePublicaValida(provedor, publicaNova)) {
      return res.status(400).json({ erro: provedor === 'PAGARME' ? 'A chave pública do Pagar.me começa com pk_.' : 'A Public Key do Mercado Pago começa com APP_USR-.', campos: ['chavePublica'] });
    }
    // Chave publica guardada junto da credencial (mesmo registro do cofre).
    const credAtual = await prisma.credencial.findFirst({
      where: { clienteId, tipo: TIPO_CREDENCIAL_POR_PROVEDOR[provedor] }, orderBy: { criadoEm: 'desc' }, select: { id: true },
    });
    const dadosAtuais = credAtual
      ? (await require('../credenciais').carregarCredencialDecifrada({ credencialId: credAtual.id, clienteId }).catch(() => null))?.dados || null
      : null;
    if (typeof chave === 'string' && chave.trim()) {
      const montado = chaveDoCliente.montarPayload(provedor, chave, segredoWebhook);
      if (montado.erro) return res.status(400).json({ erro: montado.erro, campos: ['chave'] });
      const publica = publicaNova || dadosAtuais?.publicKey;
      if (publica) montado.payload.publicKey = publica;
      const teste = await chaveDoCliente.testarChave(provedor, montado.payload);
      if (!teste.ok) return res.status(400).json({ erro: teste.erro, campos: ['chave'] });
      contaProvedor = teste.conta || null;
      credencialId = await chaveDoCliente.gravarChave({
        clienteId, provedor, tipo: montado.tipo, payload: montado.payload, usuarioId: req.usuario.id,
      });
    }
    if (!credencialId && publicaNova && credAtual && dadosAtuais) {
      // So a chave publica mudou: regrava a credencial existente com ela.
      credencialId = await chaveDoCliente.gravarChave({
        clienteId, provedor, tipo: TIPO_CREDENCIAL_POR_PROVEDOR[provedor], payload: { ...dadosAtuais, publicKey: publicaNova }, usuarioId: req.usuario.id,
      });
    }
    if (!credencialId) {
      // Sem chave nova: reaproveita a que o cliente ja tem pra esse provedor.
      const ja = await prisma.credencial.findFirst({
        where: { clienteId, tipo: TIPO_CREDENCIAL_POR_PROVEDOR[provedor] },
        orderBy: { criadoEm: 'desc' }, select: { id: true },
      });
      credencialId = ja?.id || null;
    }
    if (!credencialId && ativo !== false) {
      return res.status(400).json({ erro: 'Cole a chave do provedor para ativar as cobrancas.', campos: ['chave'] });
    }
    // Valida a credencial: existe, e do tenant, e e do tipo certo pro provedor.
    if (credencialId) {
      const cred = await prisma.credencial.findFirst({
        where: { id: credencialId, clienteId },
        select: { tipo: true },
      });
      if (!cred) return res.status(400).json({ erro: 'Credencial nao encontrada para este tenant.' });
      const tipoEsperado = TIPO_CREDENCIAL_POR_PROVEDOR[provedor];
      if (cred.tipo !== tipoEsperado) {
        return res.status(400).json({ erro: `A credencial precisa ser do tipo ${tipoEsperado} para ${provedor}.` });
      }
    }

    const dados = {
      provedor,
      credencialId: credencialId || null,
      ativo: ativo === undefined ? true : ativo === true,
    };
    const config = await prisma.configuracaoPagamento.upsert({
      where: { clienteId },
      create: { clienteId, ...dados },
      update: dados,
      select: { provedor: true, credencialId: true, ativo: true, atualizadoEm: true },
    });
    const mascaras = await chaveDoCliente.chavesMascaradas(clienteId);
    res.json({ ...config, chaveConfigurada: !!config.credencialId, contaProvedor, chaveMascarada: mascaras[provedor] || null });
  } catch (e) {
    console.error('[pagamentos/config put]', e);
    res.status(500).json({ erro: 'Erro ao salvar configuracao de pagamento.' });
  }
});

// --- Cobrancas ---

// GET /pagamentos/resumo — numeros do topo da tela, somados no banco sobre
// TODAS as cobrancas (a lista abaixo traz so as 100 mais recentes, e os
// cartoes somavam so o que estava carregado).
roteador.get('/resumo', async (req, res) => {
  try {
    const clienteId = req.usuario.clienteId;
    const agora = new Date();
    // Mes e semana no horario de Brasilia.
    const br = new Date(agora.getTime() - 3 * 3600 * 1000);
    const inicioMes = new Date(`${br.toISOString().slice(0, 7)}-01T00:00:00-03:00`);
    const semanaAtras = new Date(agora.getTime() - 7 * 24 * 3600 * 1000);
    const somar = (where) => prisma.cobranca.aggregate({ where: { clienteId, ...where }, _sum: { valor: true }, _count: true });
    const [pagasMes, pendentes, vencidas, vencidasSemana, estornadasMes, porStatus, pagas] = await Promise.all([
      somar({ status: 'PAGO', pagoEm: { gte: inicioMes } }),
      somar({ status: 'PENDENTE' }),
      somar({ status: 'EXPIRADO' }),
      prisma.cobranca.count({ where: { clienteId, status: 'EXPIRADO', OR: [{ vencimento: { gte: semanaAtras } }, { vencimento: null, atualizadoEm: { gte: semanaAtras } }] } }),
      somar({ status: 'ESTORNADO', atualizadoEm: { gte: inicioMes } }),
      prisma.cobranca.groupBy({ by: ['status'], where: { clienteId }, _count: true }),
      prisma.cobranca.findMany({ where: { clienteId, status: 'PAGO', pagoEm: { gte: inicioMes } }, select: { pagoEm: true, criadoEm: true }, take: 5000 }),
    ]);
    const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
    // Pagamento "antes" da criacao (provedor sem hora) nao conta como rapido.
    const comHora = pagas.filter((c) => c.pagoEm && c.criadoEm && c.pagoEm >= c.criadoEm);
    const rapidas = comHora.filter((c) => c.pagoEm - c.criadoEm <= 10 * 60 * 1000);
    const contagem = Object.fromEntries(porStatus.map((s) => [s.status, s._count]));
    res.json({
      recebido: r2(pagasMes._sum.valor), qtdPagasMes: pagasMes._count,
      aguardando: r2(pendentes._sum.valor), qtdPendentes: pendentes._count,
      vencido: r2(vencidas._sum.valor), qtdVencidas: vencidas._count, qtdVencidasSemana: vencidasSemana,
      estornado: r2(estornadasMes._sum.valor), qtdEstornadas: estornadasMes._count,
      pctRapido: comHora.length ? Math.round((rapidas.length / comHora.length) * 100) : null,
      qtdPagasComHora: comHora.length,
      porStatus: contagem,
      total: porStatus.reduce((s, x) => s + x._count, 0),
    });
  } catch (e) {
    console.error('[pagamentos/resumo]', e);
    res.status(500).json({ erro: 'Erro ao somar as cobrancas.' });
  }
});

// GET /pagamentos/cobrancas?status=PENDENTE
roteador.get('/cobrancas', async (req, res) => {
  try {
    const where = { clienteId: req.usuario.clienteId };
    if (req.query.status) where.status = String(req.query.status).toUpperCase();
    const cobrancas = await prisma.cobranca.findMany({
      where, select: CAMPOS_COBRANCA, orderBy: { criadoEm: 'desc' }, take: 100,
    });
    res.json(cobrancas);
  } catch (e) {
    console.error('[pagamentos/cobrancas list]', e);
    res.status(500).json({ erro: 'Erro ao listar cobrancas.' });
  }
});

// POST /pagamentos/cobrancas -> cria Pix ou link via adapter, persiste Cobranca.
roteador.post('/cobrancas', async (req, res) => {
  try {
    const clienteId = req.usuario.clienteId;
    const { origem, refId, valor, metodo, descricao, vencimento, pagador, leadId } = req.body || {};

    // Centavos arredondados e teto: o provedor recusa fracao de centavo.
    const lido = lerDinheiro(valor, { min: 0.01, max: 1_000_000 });
    if (!lido.ok) return res.status(400).json({ erro: lido.erro });
    const valorNum = lido.valor;
    const met = String(metodo || 'PIX').toUpperCase();
    if (!METODOS.includes(met)) {
      return res.status(400).json({ erro: `Metodo invalido. Use: ${METODOS.join(', ')}.` });
    }
    const org = String(origem || 'AVULSA').toUpperCase();
    if (!ORIGENS.includes(org)) {
      return res.status(400).json({ erro: `Origem invalida. Use: ${ORIGENS.join(', ')}.` });
    }

    // Nucleo (cria PENDENTE, chama o PSP, atualiza com o resultado) vive em
    // services/pagamentoService.js — reusado tambem pela ferramenta do bot.
    const resultado = await criarCobranca({
      clienteId, origem: org, refId: refId || null, valor: valorNum, metodo: met, descricao, vencimento,
      pagador: pagador && typeof pagador === 'object' ? pagador : undefined,
      // Lead (cliente final) opcional: completa nome/telefone/CPF do pagador.
      leadId: typeof leadId === 'string' && leadId ? leadId : null,
      // Mesma tentativa repetida (clique duplo, rede reenviou) devolve a mesma cobranca.
      chaveRepeticao: require('../utils/chaveRepeticao').lerChaveRepeticao(req),
    });
    // Filtra de volta pro mesmo contrato de sempre (o service devolve o
    // registro completo + qrCodeBase64; a rota HTTP nunca expos clienteId
    // nem itensPendentes).
    const camposFiltrados = Object.fromEntries(
      Object.entries(resultado).filter(([k]) => k in CAMPOS_COBRANCA || k === 'qrCodeBase64')
    );
    res.status(resultado.repetida ? 200 : 201).json(camposFiltrados);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message, codigo: e.codigo, campos: e.campos });
    console.error('[pagamentos/cobrancas create]', e);
    res.status(500).json({ erro: 'Erro ao criar cobranca.' });
  }
});

// GET /pagamentos/cobrancas/:id -> detalhe.
roteador.get('/cobrancas/:id', async (req, res) => {
  try {
    const cobranca = await prisma.cobranca.findFirst({
      where: { id: req.params.id, clienteId: req.usuario.clienteId },
      select: CAMPOS_COBRANCA,
    });
    if (!cobranca) return res.status(404).json({ erro: 'Cobranca nao encontrada.' });
    res.json(cobranca);
  } catch (e) {
    console.error('[pagamentos/cobrancas get]', e);
    res.status(500).json({ erro: 'Erro ao carregar cobranca.' });
  }
});

// POST /pagamentos/cobrancas/:id/sincronizar -> consulta o status no PSP e
// aplica (mesma regra idempotente do webhook).
roteador.post('/cobrancas/:id/sincronizar', async (req, res) => {
  try {
    const clienteId = req.usuario.clienteId;
    const cobranca = await prisma.cobranca.findFirst({ where: { id: req.params.id, clienteId } });
    if (!cobranca) return res.status(404).json({ erro: 'Cobranca nao encontrada.' });
    if (!cobranca.provedorCobrancaId) {
      return res.status(400).json({ erro: 'Cobranca sem id no provedor — nada a sincronizar.' });
    }
    const { psp, config } = await provedorDoTenant(clienteId);
    // Cobranca feita em outro provedor (o negocio trocou depois): a chave
    // atual nao consulta la, e nao deve ser enviada a outro provedor.
    if (config.provedor !== cobranca.provedor) {
      return res.status(409).json({ erro: 'Essa cobrança foi criada em outro provedor de pagamento. Não dá para consultar com a conta atual.' });
    }
    const { status, pagoEm } = await psp.consultarStatus(cobranca.provedorCobrancaId);
    const atualizada = await aplicarStatusCobranca(cobranca, status, pagoEm);
    res.json(atualizada);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    console.error('[pagamentos/cobrancas sync]', e);
    res.status(500).json({ erro: 'Erro ao sincronizar cobranca.' });
  }
});

// GET /pagamentos/cobrancas/:id/estorno -> da para estornar agora? Se nao, o
// motivo diz onde cancelar antes (regras em services/estornoCobranca).
roteador.get('/cobrancas/:id/estorno', async (req, res) => {
  try {
    const r = await require('../services/estornoCobranca').consultarEstorno({ clienteId: req.usuario.clienteId, cobrancaId: req.params.id });
    if (r.codigo === 'NAO_ENCONTRADA') return res.status(404).json({ erro: r.motivo });
    res.json(r);
  } catch (e) {
    console.error('[pagamentos/estorno consulta]', e);
    res.status(500).json({ erro: 'Erro ao consultar o estorno.' });
  }
});

// POST /pagamentos/cobrancas/:id/estornar -> devolve o dinheiro no provedor.
roteador.post('/cobrancas/:id/estornar', async (req, res) => {
  try {
    const r = await require('../services/estornoCobranca').estornarCobranca({
      clienteId: req.usuario.clienteId, cobrancaId: req.params.id, usuarioNome: req.usuario?.nome || null,
    });
    if (!r.ok) return res.status(r.status).json({ erro: r.erro, codigo: r.codigo });
    const cobranca = await prisma.cobranca.findFirst({ where: { id: req.params.id, clienteId: req.usuario.clienteId }, select: CAMPOS_COBRANCA });
    res.json({ ok: true, valor: r.valor, cobranca });
  } catch (e) {
    console.error('[pagamentos/estornar]', e);
    res.status(500).json({ erro: 'Erro ao estornar a cobrança.' });
  }
});

module.exports = roteador;
