// Conta do tenant: plano, situacao da assinatura, assistente de inicio e
// configuracoes da Fase 1 (link publico, caixa automatico, lembretes).
//
//   GET  /conta/resumo        -> tudo que o front precisa pro banner + checklist
//   PUT  /conta/configuracoes -> { slugPublico?, caixaAutomatico?, configLembrete? }
//   GET  /conta/online        -> o que falta pro link de agendamento e pro catalogo online
//
// Sem requerModuloLiberado de proposito: precisa responder mesmo com o
// trial vencido (e justamente quando o banner mais importa). A escrita
// respeita o bloqueio suave pela checagem explicita abaixo.

const express = require('express');
const prisma = require('../prisma');
const middlewareAutenticacao = require('../middlewares/auth.middleware');
const { requerTenant, requerPapelPrivilegiado, ehAdmin } = require('../middlewares/permissoes.middleware');
const { situacaoAssinatura } = require('../assinatura/situacao');
const { obterPlano, planosPublicos } = require('../planos/catalogo');
const { carregarPassos } = require('../onboarding/passos');
const { validarSlug } = require('../seguranca/validarConta');
const { configLembreteEfetiva, contarLembretesDoMes } = require('../agenda/lembretes');
const { limiteDo } = require('../planos/recursos');
const { contarNotasDoMes } = require('../fiscal/limiteNotas');
const rateLimit = require('express-rate-limit');
const { chaveDoIp } = require('../seguranca/ipCliente');
const { lerCupons, validarCupomParaAssinatura, reservarCupom, liberarCupom, mensalidadeComCupom, cupomPublico, ciclosDoCupom } = require('../admin/planos');
const { assinarPlano, cancelarAssinatura, manterAssinatura, faturaDeArrependimento, DIAS_ARREPENDIMENTO } = require('../assinatura/cobranca');
const { validarDocumento } = require('../utils/validacaoFiscal');
const asaasPlataforma = require('../assinatura/asaasPlataforma');

const roteador = express.Router();
roteador.use(middlewareAutenticacao);
roteador.use(requerTenant);

function clienteIdDe(req) {
  return ehAdmin(req.usuario) ? req.query.clienteId || req.body?.clienteId : req.usuario.clienteId;
}

// Link de agendamento e catalogo online: links e a lista do que falta.
roteador.get('/online', async (req, res) => {
  try {
    const clienteId = clienteIdDe(req);
    if (!clienteId) return res.status(400).json({ erro: 'clienteId obrigatorio.' });
    const cliente = await prisma.cliente.findUnique({
      where: { id: clienteId },
      select: {
        slugPublico: true, horarioFuncionamento: true, modulosLiberados: true, telefone: true,
        brandNome: true, brandLogo: true,
        plano: true, statusAssinatura: true, trialAte: true,
        configuracaoCatalogo: { select: { online: true, aceitaRetirada: true, aceitaEntrega: true, freteEntrega: true } },
      },
    });
    if (!cliente) return res.status(404).json({ erro: 'Cliente nao encontrado.' });
    const { temRecurso } = require('../planos/recursos');
    const { HORARIO_PADRAO } = require('../services/agendaSlots');
    const base = (process.env.APP_URL_PUBLICA || process.env.VITE_URL_PUBLICA || '').replace(/\/$/, '');
    const slug = cliente.slugPublico || null;

    const [servicos, profissionais, produtos, bots] = await Promise.all([
      prisma.produto.findMany({
        where: { clienteId, tipo: 'SERVICO', visibilidade: 'ATIVO' },
        select: { variacoes: { select: { preco: true, duracaoMin: true } } },
      }),
      prisma.especialista.count({ where: { clienteId, ativo: true } }),
      prisma.produto.count({ where: { clienteId, tipo: 'FISICO', visibilidade: 'ATIVO', variacoes: { some: { preco: { gt: 0 } } } } }),
      prisma.bot.findMany({
        where: { clienteId },
        select: { provedorCanal: true, statusConexaoBaileys: true, baileysNumeroConectado: true, oficialNumeroExibicao: true, webhookConfirmadoEm: true },
      }),
    ]);
    const servicosNoLink = servicos.filter((sv) => sv.variacoes.some((v) => Number.isFinite(v.preco) && v.preco >= 0)).length;
    const h = cliente.horarioFuncionamento && typeof cliente.horarioFuncionamento === 'object' ? cliente.horarioFuncionamento : null;
    const hv = h || HORARIO_PADRAO;
    const conectado = bots.find((b) => (b.provedorCanal === 'BAILEYS' && b.statusConexaoBaileys === 'CONECTADO')
      || (b.provedorCanal === 'META_CLOUD' && b.webhookConfirmadoEm));
    const numeroZap = conectado
      ? (conectado.provedorCanal === 'BAILEYS' ? conectado.baileysNumeroConectado : String(conectado.oficialNumeroExibicao || '').split('·')[0].trim()) || null
      : null;
    const cat = cliente.configuracaoCatalogo;
    // Nome da loja (Dados e marca): aparece na agenda e na loja publicas.
    const nomeLoja = (cliente.brandNome || '').trim() || null;
    const slugSugerido = nomeLoja ? require('../onboarding/cadastro').slugBase(nomeLoja) : null;

    const agendaLiberada = cliente.modulosLiberados?.AGENDA === true && temRecurso(cliente, 'linkAgendamento');
    const lojaLiberada = cliente.modulosLiberados?.VENDAS === true && temRecurso(cliente, 'catalogoOnline');
    res.json({
      slug,
      marca: { nome: nomeLoja, temLogo: Boolean(cliente.brandLogo), slugSugerido },
      agenda: agendaLiberada ? {
        link: slug && base ? `${base}/agendar/${slug}` : null,
        horario: { salvo: Boolean(h), abertura: hv.abertura, fechamento: hv.fechamento, dias: hv.dias },
        servicos: servicosNoLink,
        profissionais,
        pronto: Boolean(slug) && Boolean(nomeLoja) && servicosNoLink > 0 && profissionais > 0,
      } : null,
      loja: lojaLiberada ? {
        link: slug && base ? `${base}/loja/${slug}` : null,
        online: Boolean(cat?.online),
        produtos,
        whatsapp: numeroZap || cliente.telefone || null,
        whatsappDoBot: Boolean(numeroZap),
        retirada: Boolean(cat?.aceitaRetirada),
        entrega: Boolean(cat?.aceitaEntrega),
        frete: cat?.aceitaEntrega ? Number(cat.freteEntrega) || 0 : null,
        pronto: Boolean(slug) && Boolean(nomeLoja) && Boolean(cat?.online) && produtos > 0 && Boolean(cat?.aceitaRetirada || cat?.aceitaEntrega),
      } : null,
    });
  } catch (erro) {
    console.error('[conta/online]', erro);
    res.status(500).json({ erro: 'Erro ao carregar a agenda e a loja online.' });
  }
});

roteador.get('/resumo', async (req, res) => {
  try {
    const clienteId = clienteIdDe(req);
    if (!clienteId) return res.status(400).json({ erro: 'clienteId obrigatorio.' });
    const cliente = await prisma.cliente.findUnique({
      where: { id: clienteId },
      select: {
        nome: true, segmento: true, plano: true, statusAssinatura: true, trialAte: true,
        slugPublico: true, caixaAutomatico: true, configLembrete: true,
        cicloAssinatura: true, formaPagamento: true, canceladoEm: true, cpfCnpj: true, asaasAssinaturaId: true,
        mpAssinaturaId: true, mpAssinaturaStatus: true, mensalidade: true,
        periodoPagoAte: true, cupomPendente: true, bonusPendenteMeses: true, cancelamentoAgendadoPara: true, arrependimentoUsadoEm: true,
      },
    });
    if (!cliente) return res.status(404).json({ erro: 'Cliente nao encontrado.' });
    const mpPlanos = require('../assinatura/mercadoPagoPlanos');
    const mpCartao = require('../assinatura/mercadoPagoCartao');
    // Quem paga no cartao: confere no Mercado Pago ao abrir a tela (no maximo
    // uma vez a cada 5 minutos por loja), pra baixa nao esperar a rotina diaria.
    if (cliente.mpAssinaturaId && cartaoConferidoHaPouco(clienteId) === false) {
      const conferido = await mpCartao.conferirCartao(clienteId).catch((e) => {
        console.error('[conta/resumo] cartão', e?.statusMp || e?.status, e?.message);
        return null;
      });
      if (conferido) {
        const novo = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { statusAssinatura: true, formaPagamento: true, periodoPagoAte: true, mpAssinaturaId: true, mpAssinaturaStatus: true } });
        Object.assign(cliente, novo || {});
      }
    }
    const cartaoSituacao = mpCartao.situacaoDoCartao(cliente.mpAssinaturaStatus);
    // Chave PUBLICA do Mercado Pago: abre os campos do cartao no navegador.
    // Quem e cobrado pelo Asaas nao cadastra cartao aqui (nunca dois cobrando).
    const chaveCartao = mpPlanos.ligado() && !cliente.asaasAssinaturaId ? mpPlanos.chavePublica() : null;
    // Cancelar ainda devolve o dinheiro? (ate 7 dias do 1o pagamento)
    const pagas = await prisma.faturaAssinatura.findMany({
      where: { clienteId, status: 'PAGA' }, orderBy: { pagaEm: 'asc' }, take: 2,
      select: { valor: true, pagaEm: true, cobrancaExternaId: true },
    });
    const arrependimento = cliente.arrependimentoUsadoEm ? null : faturaDeArrependimento(pagas);

    const situacao = situacaoAssinatura(cliente);
    const plano = planosPublicos().find((p) => p.codigo === situacao.planoEfetivo);
    const [inicio, lembretesNoMes, notasNoMes] = await Promise.all([
      carregarPassos(clienteId),
      contarLembretesDoMes(clienteId),
      contarNotasDoMes(clienteId),
    ]);

    res.json({
      negocio: { nome: cliente.nome, segmento: cliente.segmento },
      assinatura: {
        ...situacao,
        trialAte: cliente.trialAte,
        planoContratado: { codigo: cliente.plano, nome: obterPlano(cliente.plano).nome },
        ciclo: cliente.cicloAssinatura,
        formaPagamento: cliente.formaPagamento,
        canceladoEm: cliente.canceladoEm,
        periodoPagoAte: cliente.periodoPagoAte,
        cancelamentoAgendadoPara: cliente.cancelamentoAgendadoPara,
        // Ate 7 dias do 1o pagamento: cancelar devolve tudo (CDC art. 49).
        estornoSeCancelar: arrependimento
          ? { valor: arrependimento.valor, ate: new Date(new Date(arrependimento.pagaEm).getTime() + DIAS_ARREPENDIMENTO * 24 * 60 * 60 * 1000) }
          : null,
        // Cupom de meses gratis esperando o 1o pagamento (so anual).
        bonusPendente: cliente.bonusPendenteMeses > 0 ? { cupom: cliente.cupomPendente, meses: cliente.bonusPendenteMeses } : null,
        temDocumento: Boolean(cliente.cpfCnpj),
        cobrancaAutomatica: asaasPlataforma.ativo() && !require('../assinatura/mercadoPagoPlanos').ligado(),
        // Planos cobrados por Pix do Mercado Pago: a fatura e paga aqui dentro.
        cobrancaPix: require('../assinatura/mercadoPagoPlanos').ligado(),
        // Cartao de credito todo mes pelo Mercado Pago: ATIVO | PENDENTE | PAUSADO | null.
        // chavePublica null = nao da pra cadastrar cartao agora. valor = o que o cartao paga por ciclo.
        cartaoRecorrente: chaveCartao || cliente.mpAssinaturaId
          ? { situacao: cartaoSituacao, chavePublica: chaveCartao, valor: require('../assinatura/cobranca').valorDaFatura(cliente) }
          : null,
        assinaturaAutomaticaAtiva: Boolean(cliente.asaasAssinaturaId),
      },
      plano,
      inicio,
      configuracoes: {
        slugPublico: cliente.slugPublico,
        caixaAutomatico: cliente.caixaAutomatico,
        lembrete: configLembreteEfetiva(cliente.configLembrete),
      },
      uso: {
        lembretesNoMes,
        lembretesLimite: limiteDo(cliente, 'lembretesMes'),
        // Notas fiscais do mes (teto do plano: limite notasMes).
        notasNoMes,
        notasLimite: limiteDo(cliente, 'notasMes'),
      },
    });
  } catch (e) {
    console.error('[conta/resumo]', e);
    res.status(500).json({ erro: 'Erro ao carregar a conta.' });
  }
});

roteador.put('/configuracoes', requerPapelPrivilegiado, async (req, res) => {
  try {
    const clienteId = clienteIdDe(req);
    if (!clienteId) return res.status(400).json({ erro: 'clienteId obrigatorio.' });
    const atual = await prisma.cliente.findUnique({
      where: { id: clienteId }, select: { plano: true, statusAssinatura: true, trialAte: true },
    });
    if (!atual) return res.status(404).json({ erro: 'Cliente nao encontrado.' });
    if (!ehAdmin(req.usuario) && situacaoAssinatura(atual).somenteLeitura) {
      return res.status(402).json({ erro: 'Conta em modo somente leitura.', codigo: 'ASSINATURA_BLOQUEADA' });
    }

    const { slugPublico, caixaAutomatico, configLembrete } = req.body || {};
    const data = {};

    if (slugPublico !== undefined) {
      // Endereco invalido ou reservado ("admin", "api"...) e recusado, nunca
      // trocado calado por outro.
      const v = validarSlug(slugPublico);
      if (v.erro) return res.status(422).json({ erro: v.erro, campos: v.campos });
      const slug = v.valor;
      const dono = await prisma.cliente.findUnique({ where: { slugPublico: slug }, select: { id: true } });
      if (dono && dono.id !== clienteId) return res.status(409).json({ erro: 'Esse endereço já está em uso. Tente outro.', campos: ['slugPublico'] });
      data.slugPublico = slug;
    }
    if (caixaAutomatico !== undefined) {
      if (typeof caixaAutomatico !== 'boolean') return res.status(422).json({ erro: 'caixaAutomatico precisa ser verdadeiro ou falso.', campos: ['caixaAutomatico'] });
      data.caixaAutomatico = caixaAutomatico;
    }
    if (configLembrete !== undefined) {
      if (configLembrete !== null && (typeof configLembrete !== 'object' || Array.isArray(configLembrete))) {
        return res.status(422).json({ erro: 'configLembrete invalida.', campos: ['configLembrete'] });
      }
      data.configLembrete = configLembrete === null ? null : configLembreteEfetiva(configLembrete);
    }

    const atualizado = await prisma.cliente.update({
      where: { id: clienteId }, data,
      select: { slugPublico: true, caixaAutomatico: true, configLembrete: true },
    });
    res.json({ ...atualizado, configLembrete: configLembreteEfetiva(atualizado.configLembrete) });
  } catch (e) {
    // Dois negocios pegando o mesmo endereco ao mesmo tempo: o indice unico
    // barra o segundo.
    if (e?.code === 'P2002') return res.status(409).json({ erro: 'Esse endereço já está em uso. Tente outro.', campos: ['slugPublico'] });
    console.error('[conta/configuracoes]', e);
    res.status(500).json({ erro: 'Erro ao salvar as configurações.' });
  }
});

// Limite proprio pras acoes de dinheiro (assinar/cancelar): evita abuso
// contra a API do Asaas em nome do Sellergy.
// A conta e por loja (nao por IP: varias lojas saem pelo mesmo endereco).
// Conferencia do cartao recorrente ao abrir Meu plano: uma por loja a cada 5 min.
const conferenciasDoCartao = new Map();
function cartaoConferidoHaPouco(clienteId, agora = Date.now()) {
  if (agora - (conferenciasDoCartao.get(clienteId) || 0) < 5 * 60 * 1000) return true;
  if (conferenciasDoCartao.size > 5000) conferenciasDoCartao.clear();
  conferenciasDoCartao.set(clienteId, agora);
  return false;
}

const porLoja = (prefixo) => (req) => `${prefixo}:${req.usuario?.clienteId || req.ip}`;
const limitadorAssinatura = rateLimit({
  windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  keyGenerator: porLoja('assinar'),
  message: { erro: 'Muitas tentativas. Tente de novo em alguns minutos.' },
});
// Cancelar tem contagem propria: tentativas de assinar que deram erro nao
// podem prender o cliente numa assinatura que ele quer encerrar.
const limitadorCancelar = rateLimit({
  windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  keyGenerator: porLoja('cancelar'),
  message: { erro: 'Muitas tentativas. Tente de novo em alguns minutos.' },
});

// Limite mais curto pra conferir cupom (impede chutar codigos).
const limitadorCupom = rateLimit({
  keyGenerator: chaveDoIp,
  windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  message: { erro: 'Muitas tentativas. Tente de novo em alguns minutos.' },
});

// Confere o cupom antes de assinar (so le; o uso so conta no /assinar).
//   body: { cupom, ciclo? } -> { codigo, tipo, valor, duracaoMeses, descricao, ciclos }
//   Com ciclo, recusa o cupom que nao vale nele (meses gratis: so anual).
roteador.post('/cupom', limitadorCupom, async (req, res) => {
  try {
    if (req.usuario.perfil !== 'CLIENT') return res.status(403).json({ erro: 'Só o dono da conta pode usar cupom.' });
    const cupom = req.body?.cupom;
    if (typeof cupom !== 'string' || cupom.length > 40) return res.status(422).json({ erro: 'Cupom inválido.', campos: ['cupom'] });
    const ciclo = ['MENSAL', 'ANUAL'].includes(req.body?.ciclo) ? req.body.ciclo : null;
    const v = validarCupomParaAssinatura(await lerCupons(), cupom, { clienteId: req.usuario.clienteId, ciclo });
    if (!v.ok) return res.status(422).json({ erro: v.erro, codigo: v.codigo, campos: ['cupom'] });
    res.json(cupomPublico(v.cupom));
  } catch (e) {
    console.error('[conta/cupom]', e?.message);
    res.status(500).json({ erro: 'Erro ao conferir o cupom.' });
  }
});

// O dono escolhe o plano (no teste, no fim dele ou trocando).
//   body: { plano, ciclo?: 'MENSAL'|'ANUAL', formaPagamento?: 'PIX'|'CREDIT_CARD'|'BOLETO'|'UNDEFINED', cpfCnpj? }
// Com a cobranca automatica ligada, devolve linkPagamento (pagina do Asaas).
roteador.post('/assinar', limitadorAssinatura, async (req, res) => {
  try {
    if (req.usuario.perfil !== 'CLIENT') return res.status(403).json({ erro: 'Só o dono da conta pode escolher o plano.' });
    const { plano, ciclo = 'MENSAL', formaPagamento = 'UNDEFINED', cpfCnpj, cupom } = req.body || {};
    if (!['BASIC', 'PRO', 'PREMIUM'].includes(plano)) return res.status(422).json({ erro: 'Plano inválido.', campos: ['plano'] });
    if (!['MENSAL', 'ANUAL'].includes(ciclo)) return res.status(422).json({ erro: 'Ciclo inválido.', campos: ['ciclo'] });
    if (!['PIX', 'CREDIT_CARD', 'BOLETO', 'UNDEFINED'].includes(formaPagamento)) return res.status(422).json({ erro: 'Forma de pagamento inválida.', campos: ['formaPagamento'] });
    if (cpfCnpj !== undefined && cpfCnpj !== null && cpfCnpj !== '' && !validarDocumento(cpfCnpj)) {
      return res.status(422).json({ erro: 'CPF ou CNPJ inválido.', campos: ['cpfCnpj'] });
    }
    // Contratar o plano exige o aceite explicito dos Termos (a prova e gravada
    // antes de qualquer cobranca: quem, quando, versao, plano, ip).
    if (!require('../legal/versao').aceitouTermos(req.body)) {
      return res.status(422).json({ erro: 'Para assinar, aceite os Termos de uso e a Política de privacidade.', campos: ['aceiteTermos'] });
    }
    const aceite = await require('../legal/aceite').registrarAceite({ req, contexto: 'ASSINATURA', detalhe: { plano, ciclo, formaPagamento } });
    // Cupom (cadastrado no painel admin, Planos e precos). O uso e reservado
    // com a linha travada no banco e devolvido se a assinatura falhar.
    let extra = {};
    let cupomUsado = null;
    if (cupom !== undefined && cupom !== null && cupom !== '') {
      if (typeof cupom !== 'string' || cupom.length > 40) return res.status(422).json({ erro: 'Cupom inválido.', campos: ['cupom'] });
      const v = await reservarCupom(cupom, req.usuario.clienteId, { ciclo });
      if (!v.ok) return res.status(422).json({ erro: v.erro, codigo: v.codigo, campos: ['cupom'] });
      cupomUsado = v.cupom;
      // Meses gratis (so anual): paga o ano cheio e ganha os meses no fim.
      if (cupomUsado.tipo === 'MESES_GRATIS') extra = { bonusMeses: Math.min(12, Math.max(1, Math.trunc(cupomUsado.valor))), cupomCodigo: cupomUsado.codigo };
      else extra = { mensalidade: mensalidadeComCupom(obterPlano(plano).precoMensal, cupomUsado.valor), cupomDesconto: cupomUsado.codigo };
    }
    // Desconto de % de um cupom anterior que nao vale no ciclo novo (ex.: so
    // mensal e agora assina o anual): volta ao preco cheio.
    if (extra.mensalidade === undefined) {
      const c = await prisma.cliente.findUnique({ where: { id: req.usuario.clienteId }, select: { cupomDescontoCodigo: true } });
      if (c?.cupomDescontoCodigo) {
        const anterior = (await lerCupons()).find((x) => x.codigo === c.cupomDescontoCodigo);
        if (!anterior || !ciclosDoCupom(anterior).includes(ciclo)) extra = { ...extra, mensalidade: 0, cupomDesconto: null };
      }
    }
    let r;
    try {
      r = await assinarPlano(req.usuario.clienteId, plano, { ciclo, formaPagamento, cpfCnpj: cpfCnpj ? String(cpfCnpj).replace(/\D/g, '') : undefined, ...extra });
    } catch (e) {
      if (cupomUsado) await liberarCupom(cupomUsado.codigo, req.usuario.clienteId).catch((x) => console.error('[conta/assinar] liberar cupom', x?.message));
      throw e;
    }
    // Trocou pro mensal (ou por outro cupom) antes de pagar: o cupom de meses
    // gratis anterior volta pra conta.
    if (r.cupomDescartado) await liberarCupom(r.cupomDescartado, req.usuario.clienteId).catch((x) => console.error('[conta/assinar] devolver cupom', x?.message));
    if (cupomUsado?.tipo === 'PERCENTUAL' && cupomUsado.duracaoMeses) {
      const { registrarDescontoTemporario, somarMeses } = require('../assinatura/cobranca');
      await registrarDescontoTemporario(req.usuario.clienteId, somarMeses(new Date(), cupomUsado.duracaoMeses));
    }
    // Comprovante da contratacao com a copia do aceite, fora da resposta.
    prisma.usuario.findFirst({ where: { id: req.usuario.id, clienteId: req.usuario.clienteId }, select: { nome: true, email: true } })
      .then((usuario) => require('../utils/emailDono').enviarAoDono(req.usuario.clienteId, require('../assinatura/emailsConta').montarComprovanteAssinatura({
        nomeNegocio: r.cliente.brandNome || r.cliente.nome, plano: obterPlano(r.cliente.plano).nome, ciclo: r.cliente.cicloAssinatura,
        formaPagamento, valor: Number(r.primeiraCobranca?.valor || 0), vencimento: r.primeiraCobranca?.vencimento, aceite, usuario,
        aguardandoPagamento: r.cliente.statusAssinatura === 'AGUARDANDO_PAGAMENTO',
      })))
      .catch((e) => console.error('[conta/assinar] comprovante', e?.message));
    res.status(201).json({
      plano: obterPlano(r.cliente.plano).nome,
      ciclo: r.cliente.cicloAssinatura,
      statusAssinatura: r.cliente.statusAssinatura,
      modo: r.modo,
      linkPagamento: r.linkPagamento,
      // Cartao todo mes (Mercado Pago): falta cadastrar o cartao, na propria tela.
      cartaoPendente: r.cartaoPendente === true,
      faturaId: r.faturaId || null,
      fatura: r.fatura,
      primeiraCobranca: r.primeiraCobranca || null,
      // Cupom de meses gratis esperando o 1o pagamento (so anual).
      bonusPendente: extra?.bonusMeses && ciclo === 'ANUAL' ? { cupom: extra.cupomCodigo, meses: extra.bonusMeses } : null,
    });
  } catch (e) {
    if (e.status === 422) return res.status(422).json({ erro: e.message, campos: e.campos || [] });
    if (e.codigo === 'ASAAS_PLATAFORMA') {
      console.error('[conta/assinar] asaas', e.status, e.message);
      const { status, codigo, erro } = require('../assinatura/asaasPlataforma').erroParaCliente(e, req.body?.formaPagamento);
      return res.status(status).json({ erro, codigo });
    }
    console.error('[conta/assinar]', e);
    res.status(500).json({ erro: 'Erro ao assinar o plano.' });
  }
});

// Cartao de credito todo mes (Mercado Pago). O cartao e digitado em campos do
// proprio Mercado Pago dentro da tela; aqui chega so o token de uso unico
// (nunca numero, validade ou codigo), que nao e gravado nem escrito em log.
//   POST   body: { token, emailCartao? } -> { situacao: 'ATIVO' }
//   DELETE -> volta a pagar por Pix a cada fatura
const CAMPOS_DE_CARTAO = ['numero', 'number', 'cardNumber', 'card_number', 'cvv', 'cvc', 'securityCode', 'security_code', 'validade', 'expiration', 'expirationMonth', 'expirationYear'];
roteador.post('/cartao', limitadorAssinatura, async (req, res) => {
  try {
    if (req.usuario.perfil !== 'CLIENT') return res.status(403).json({ erro: 'Só o dono da conta pode cadastrar o cartão.' });
    const corpo = req.body || {};
    // Dado de cartao nunca e aceito aqui: so o token do Mercado Pago.
    if (CAMPOS_DE_CARTAO.some((k) => k in corpo)) return res.status(422).json({ erro: 'Dados de cartão não são aceitos. Use o formulário da tela.' });
    const { token, emailCartao } = corpo;
    if (emailCartao !== undefined && emailCartao !== null && (typeof emailCartao !== 'string' || emailCartao.length > 254)) return res.status(422).json({ erro: 'E-mail inválido.', campos: ['emailCartao'] });
    const r = await require('../assinatura/mercadoPagoCartao').ativarCartao(req.usuario.clienteId, { token, emailPagador: emailCartao || null });
    res.json(r);
  } catch (e) {
    if ([409, 422].includes(e?.status)) {
      if (e.codigo === 'CARTAO_RECUSADO') console.warn('[conta/cartao] recusado', e.statusMp || '', e.detalhe || '');
      return res.status(e.status).json({ erro: e.message, codigo: e.codigo || undefined, campos: e.campos || [] });
    }
    console.error('[conta/cartao]', e?.statusMp || e?.status, e?.message, e?.detalhe || '');
    res.status(502).json({ erro: 'Não foi possível cadastrar o cartão agora. Tente de novo em instantes.' });
  }
});

roteador.delete('/cartao', limitadorCancelar, async (req, res) => {
  try {
    if (req.usuario.perfil !== 'CLIENT') return res.status(403).json({ erro: 'Só o dono da conta pode mudar a forma de pagamento.' });
    await require('../assinatura/mercadoPagoCartao').cancelarCartao(req.usuario.clienteId);
    res.json({ ok: true });
  } catch (e) {
    console.error('[conta/cartao] encerrar', e?.statusMp || e?.status, e?.message);
    if (e?.status === 409) return res.status(409).json({ erro: e.message });
    res.status(502).json({ erro: 'Não foi possível encerrar a cobrança no cartão agora. Tente de novo em instantes.' });
  }
});

// O dono cancela. Conta fica so pra consulta; nada e apagado.
roteador.post('/cancelar', limitadorCancelar, async (req, res) => {
  try {
    if (req.usuario.perfil !== 'CLIENT') return res.status(403).json({ erro: 'Só o dono da conta pode cancelar.' });
    const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim().slice(0, 300) : null;
    const cliente = await cancelarAssinatura(req.usuario.clienteId, { motivo });
    if (cliente.estorno && !cliente.estorno.ok) console.error('[conta/cancelar] estorno recusado', req.usuario.clienteId, cliente.estorno.erro);
    // O erro do Asaas fica so no CRM.
    res.json({ ...cliente, estorno: cliente.estorno ? { ok: cliente.estorno.ok, valor: cliente.estorno.valor } : null });
  } catch (e) {
    console.error('[conta/cancelar]', e?.message);
    res.status(500).json({ erro: 'Erro ao cancelar a assinatura.' });
  }
});

// Desfaz o cancelamento agendado: volta a cobrar no fim do periodo pago.
roteador.post('/manter', limitadorCancelar, async (req, res) => {
  try {
    if (req.usuario.perfil !== 'CLIENT') return res.status(403).json({ erro: 'Só o dono da conta pode mudar a assinatura.' });
    const r = await manterAssinatura(req.usuario.clienteId);
    res.json({ ok: true, statusAssinatura: r.cliente?.statusAssinatura, primeiraCobranca: r.primeiraCobranca || null });
  } catch (e) {
    if (e.code === 'SEM_CANCELAMENTO') return res.status(409).json({ erro: 'Não há cancelamento agendado nesta conta.' });
    if (e.status) {
      console.error('[conta/manter] asaas', e.status, e.message);
      return res.status(502).json({ erro: 'O sistema de pagamento não respondeu. Tente de novo em alguns minutos.' });
    }
    console.error('[conta/manter]', e?.message);
    res.status(500).json({ erro: 'Erro ao manter a assinatura.' });
  }
});

// Pagar a fatura na tela: Pix (QR e copia e cola) e boleto (linha e PDF).
// ?so=status so confere se o pagamento ja caiu (a tela consulta enquanto
// espera o Pix), por isso o limite e folgado.
const limitadorPagamento = rateLimit({
  windowMs: 15 * 60 * 1000, max: 240, standardHeaders: true, legacyHeaders: false,
  keyGenerator: porLoja('pagar'),
  message: { erro: 'Muitas consultas. Tente de novo em alguns minutos.' },
});
roteador.get('/faturas/:id/pagamento', requerPapelPrivilegiado, limitadorPagamento, async (req, res) => {
  try {
    const clienteId = clienteIdDe(req);
    if (!clienteId) return res.status(400).json({ erro: 'clienteId obrigatorio.' });
    const { dadosDePagamento } = require('../assinatura/pagamentoFatura');
    res.json(await dadosDePagamento(clienteId, String(req.params.id), { so: req.query.so === 'status' ? 'status' : null }));
  } catch (e) {
    if (e.codigo === 'FATURA_NAO_ENCONTRADA') return res.status(404).json({ erro: e.message });
    if (e.codigo === 'ASAAS_PLATAFORMA') {
      console.error('[conta/pagamento] asaas', e.status, e.message);
      return res.status(503).json({ erro: 'Não conseguimos falar com o sistema de pagamento agora. Tente de novo em alguns minutos.' });
    }
    console.error('[conta/pagamento]', e);
    res.status(500).json({ erro: 'Erro ao carregar o pagamento.' });
  }
});

// Faturas da assinatura: so a dona ou administrador (vendedor nao ve).
// Recibo (comprovante do Asaas) de uma fatura paga -> { url }.
roteador.get('/faturas/:id/recibo', requerPapelPrivilegiado, limitadorPagamento, async (req, res) => {
  try {
    const clienteId = clienteIdDe(req);
    if (!clienteId) return res.status(400).json({ erro: 'clienteId obrigatorio.' });
    const { reciboDaFatura } = require('../assinatura/pagamentoFatura');
    res.json(await reciboDaFatura(clienteId, String(req.params.id)));
  } catch (e) {
    if (['FATURA_NAO_ENCONTRADA', 'RECIBO_INDISPONIVEL', 'FATURA_NAO_PAGA'].includes(e.codigo)) return res.status(e.status).json({ erro: e.message, codigo: e.codigo });
    if (e.codigo === 'ASAAS_PLATAFORMA') {
      console.error('[conta/recibo] asaas', e.status, e.message);
      return res.status(503).json({ erro: 'Não conseguimos falar com o sistema de pagamento agora. Tente de novo em alguns minutos.' });
    }
    console.error('[conta/recibo]', e);
    res.status(500).json({ erro: 'Erro ao buscar o recibo.' });
  }
});

// PDF da nota fiscal da fatura (quando a plataforma emite pelo Asaas).
roteador.get('/faturas/:id/nota', requerPapelPrivilegiado, limitadorPagamento, async (req, res) => {
  try {
    const clienteId = clienteIdDe(req);
    if (!clienteId) return res.status(400).json({ erro: 'clienteId obrigatorio.' });
    const r = await require('../assinatura/notaFiscal').notaDaFatura(clienteId, String(req.params.id));
    if (!r.url) return res.status(409).json({ erro: r.mensagem, codigo: 'NOTA_PENDENTE', status: r.status });
    res.json({ url: r.url });
  } catch (e) {
    if (e.code === 'P2025') return res.status(404).json({ erro: e.message });
    if (e.code === 'NOTA_INDISPONIVEL') return res.status(404).json({ erro: e.message, codigo: e.code });
    console.error('[conta/nota]', e?.status, e?.message);
    res.status(503).json({ erro: 'Não conseguimos buscar a nota agora. Tente de novo em alguns minutos.' });
  }
});

roteador.get('/faturas', requerPapelPrivilegiado, async (req, res) => {
  try {
    const clienteId = clienteIdDe(req);
    if (!clienteId) return res.status(400).json({ erro: 'clienteId obrigatorio.' });
    const faturas = await prisma.faturaAssinatura.findMany({
      // Cobranca cancelada (desistencia, troca, teste) nao e conta a pagar:
      // so o CRM mostra. Estorno tambem fica no Asaas.
      where: { clienteId, status: { not: 'CANCELADA' } }, orderBy: { vencimento: 'desc' }, take: 24,
      select: {
        id: true, competencia: true, valor: true, vencimento: true, status: true, linkPagamento: true, pagaEm: true, formaPagamento: true,
        periodoInicio: true, periodoFim: true, cobrancaExternaId: true, bonusMeses: true, cupomCodigo: true,
        notaFiscalId: true, notaFiscalStatus: true,
      },
    });
    // temRecibo: so faturas pagas pelo Asaas (baixa manual nao tem comprovante).
    // temNota: nota agendada ou autorizada (o PDF e consultado ao clicar).
    res.json(faturas.map(({ cobrancaExternaId, notaFiscalId, notaFiscalStatus, ...f }) => ({
      ...f,
      temRecibo: f.status === 'PAGA' && Boolean(cobrancaExternaId),
      temNota: Boolean(notaFiscalId) && !['ERROR', 'CANCELED'].includes(notaFiscalStatus),
    })));
  } catch (e) {
    console.error('[conta/faturas]', e);
    res.status(500).json({ erro: 'Erro ao listar faturas.' });
  }
});

module.exports = roteador;
