// Resumo do dia pro celular da dona (3 numeros, agenda, avisos) e "Cobrar rapido".
// Montado em /hoje (src/index.js). Frente C da fase 2.
//
//   GET  /hoje                 -> vendeu hoje, a receber, saldo do caixa, horarios e avisos
//   POST /hoje/cobrar          -> { centavos, descricao?, cpfCnpj? } gera Pix avulso (criarCobranca; Asaas pede cpfCnpj)
//   GET  /hoje/cobrancas/:id   -> status do Pix (a tela consulta a cada poucos segundos)
//
// So dona/ADMINISTRADOR: a tela mostra dinheiro do negocio.

const express = require('express');
const prisma = require('../prisma');
const middlewareAutenticacao = require('../middlewares/auth.middleware');
const { requerTenant, requerPapelPrivilegiado, requerModuloLiberado } = require('../middlewares/permissoes.middleware');
const { helpers: caixa } = require('../controllers/CaixaController');
const { criarCobranca } = require('../services/pagamentoService');
const { lerChaveRepeticao } = require('../utils/chaveRepeticao');
const { exigeCpfCnpj } = require('../services/pagadorCobranca');
const { intervaloDoDia, valorDosCentavos, ROTULO_STATUS_AGENDA, arred } = require('../hoje/regras');
const { valorAposSinal } = require('../agenda/sinal');

const roteador = express.Router();
const LIMITE_HORARIOS_DIA = 1000;
roteador.use(middlewareAutenticacao);
roteador.use(requerTenant);
roteador.use(requerPapelPrivilegiado);
roteador.use((req, res, next) => (req.usuario.clienteId ? next() : res.status(403).json({ erro: 'Entre com a conta do negócio.' })));

roteador.get('/', async (req, res) => {
  try {
    const clienteId = req.usuario.clienteId;
    const agora = new Date();
    const { inicio, fim } = intervaloDoDia(agora);

    const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { modulosLiberados: true } });
    const modulos = cliente?.modulosLiberados || {};

    const [vendas, aReceber, sessao, agendamentos, avisos, configPagamento] = await Promise.all([
      prisma.venda.aggregate({
        where: { clienteId, status: 'COMPLETED', data: { gte: inicio, lt: fim } },
        _sum: { valor: true }, _count: true,
      }),
      prisma.cobranca.aggregate({
        where: { clienteId, status: 'PENDENTE', OR: [{ vencimento: null }, { vencimento: { gte: agora } }] },
        _sum: { valor: true }, _count: true,
      }),
      caixa.buscarSessaoAberta(clienteId),
      modulos.AGENDA === true
        ? prisma.agendamento.findMany({
          where: { clienteId, data: { gte: inicio, lt: fim }, status: { not: 'CANCELED' } },
          select: {
            id: true, data: true, nomeCliente: true, servico: true, status: true, duracao: true,
            preco: true, sinalValor: true, sinalStatus: true, pacoteClienteId: true,
            especialista: { select: { nome: true } },
          },
          orderBy: { data: 'asc' },
          // Sem corte em 60: dia cheio mostrava so ate o meio da tarde. O teto
          // aqui so protege a resposta (um dia real nao chega perto disso).
          take: LIMITE_HORARIOS_DIA,
        })
        : Promise.resolve(null),
      prisma.notificacao.findMany({
        where: (() => {
          // Avisos da equipe so pra quem pode ver o modulo (utils/notificacoes.js).
          const equipe = require('../utils/notificacoes').filtroAvisosDaEquipe({ perfil: req.usuario.perfil, permissoes: req.usuarioAtual?.permissoes });
          return { clienteId, OR: [{ usuarioId: req.usuario.id }, ...(equipe ? [{ usuarioId: null, ...equipe }] : [])] };
        })(),
        select: { id: true, titulo: true, mensagem: true, link: true, lida: true, criadoEm: true },
        orderBy: { criadoEm: 'desc' },
        take: 6,
      }),
      prisma.configuracaoPagamento.findUnique({ where: { clienteId }, select: { ativo: true, provedor: true } }),
    ]);

    const saldo = sessao ? await caixa.calcularSaldoEsperado(sessao.id) : null;

    res.json({
      data: inicio,
      vendeu: { valor: arred(vendas._sum.valor), quantidade: vendas._count },
      aReceber: { valor: arred(aReceber._sum.valor), quantidade: aReceber._count },
      caixa: sessao ? { aberto: true, saldo: arred(saldo), abertoEm: sessao.abertaEm } : { aberto: false, saldo: null },
      agenda: agendamentos === null ? null : {
        total: agendamentos.length,
        horarios: agendamentos.map((a) => ({
            id: a.id,
            inicio: a.data,
            cliente: a.nomeCliente,
            servico: a.servico,
            profissional: a.especialista?.nome || null,
            // Quanto entra no caixa ao concluir (pacote nao cobra; sinal pago ja entrou).
            aReceber: a.pacoteClienteId ? 0 : Math.max(0, valorAposSinal({ preco: Number(a.preco) > 0 ? a.preco : 0, sinalValor: a.sinalValor, sinalStatus: a.sinalStatus })),
            status: a.status,
            rotuloStatus: ROTULO_STATUS_AGENDA[a.status] || a.status,
            passou: new Date(a.data).getTime() < agora.getTime(),
            // Fim previsto: separa "em atendimento" de "passou da hora e nao foi concluido".
            fim: new Date(new Date(a.data).getTime() + (Number(a.duracao) > 0 ? Number(a.duracao) : 30) * 60000),
        })),
      },
      avisos,
      pagamentoConfigurado: Boolean(configPagamento?.ativo) && modulos.PAGAMENTOS === true,
      // Asaas pede CPF/CNPJ de quem paga: o "Cobrar rapido" mostra o campo.
      pagamentoExigeCpf: Boolean(configPagamento?.ativo) && exigeCpfCnpj(configPagamento?.provedor),
    });
  } catch (e) {
    console.error('[hoje/resumo]', e);
    res.status(500).json({ erro: 'Não foi possível carregar o resumo de hoje.' });
  }
});

const CAMPOS_PIX = { id: true, valor: true, status: true, qrCode: true, pagoEm: true, criadoEm: true, vencimento: true };

roteador.post('/cobrar', requerModuloLiberado('PAGAMENTOS'), async (req, res) => {
  try {
    const { valor, erro } = valorDosCentavos(req.body?.centavos);
    if (erro) return res.status(422).json({ erro, campos: ['centavos'] });
    const descricao = typeof req.body?.descricao === 'string' && req.body.descricao.trim()
      ? req.body.descricao.trim().slice(0, 80)
      : 'Cobrança rápida';
    const cpfCnpj = typeof req.body?.cpfCnpj === 'string' ? req.body.cpfCnpj : undefined;
    const cobranca = await criarCobranca({
      clienteId: req.usuario.clienteId, origem: 'AVULSA', refId: 'COBRANCA_RAPIDA', valor, metodo: 'PIX', descricao,
      pagador: cpfCnpj ? { cpfCnpj } : undefined,
      // Mesma tentativa repetida (clique duplo, rede reenviou) devolve o mesmo Pix.
      chaveRepeticao: lerChaveRepeticao(req),
    });
    const resposta = Object.fromEntries(Object.keys(CAMPOS_PIX).map((k) => [k, cobranca[k] ?? null]));
    return res.status(cobranca.repetida ? 200 : 201).json({ ...resposta, qrCodeBase64: cobranca.qrCodeBase64 || null });
  } catch (e) {
    if (e.status === 400 && /nao configurado|inativo/i.test(e.message)) {
      return res.status(400).json({ erro: 'Configure o recebimento por Pix antes de cobrar.', codigo: 'PAGAMENTO_NAO_CONFIGURADO' });
    }
    if (e.codigo === 'PAGADOR_SEM_CPF' || e.codigo === 'CPF_CNPJ_INVALIDO') {
      return res.status(422).json({ erro: e.message, codigo: e.codigo, campos: e.campos });
    }
    if (e.codigo === 'EM_ANDAMENTO' || e.codigo === 'CHAVE_REPETIDA') return res.status(409).json({ erro: e.message, codigo: e.codigo });
    if (e.status) return res.status(e.status >= 500 ? 502 : e.status).json({ erro: 'O provedor de pagamento não respondeu. Tente de novo.' });
    console.error('[hoje/cobrar]', e);
    return res.status(500).json({ erro: 'Não foi possível gerar o Pix.' });
  }
});

roteador.get('/cobrancas/:id', async (req, res) => {
  try {
    const cobranca = await prisma.cobranca.findFirst({
      where: { id: req.params.id, clienteId: req.usuario.clienteId, origem: 'AVULSA' },
      select: CAMPOS_PIX,
    });
    if (!cobranca) return res.status(404).json({ erro: 'Cobrança não encontrada.' });
    return res.json(cobranca);
  } catch (e) {
    console.error('[hoje/cobranca]', e);
    return res.status(500).json({ erro: 'Não foi possível consultar o Pix.' });
  }
});

module.exports = roteador;
