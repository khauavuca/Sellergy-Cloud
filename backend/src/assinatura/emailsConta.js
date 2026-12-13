// E-mails da conta do negocio no Sellergy: boas-vindas ao criar a conta e
// comprovante da contratacao do plano (com a copia do aceite dos Termos).
// Funcoes PURAS: devolvem o conteudo pro modelo unico (utils/emailModelo.js).

const { brl } = require('../pedidos/regras');
const { baseUrlApp } = require('../utils/emailModelo');

const NOME_FORMA = { PIX: 'Pix', BOLETO: 'Boleto', CREDIT_CARD: 'Cartão de crédito', UNDEFINED: 'A escolher na hora de pagar' };
const dataHora = (d) => new Date(d).toLocaleString('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
}).replace(',', ' às');
const dataBr = (iso) => String(iso || '').split('-').reverse().join('/');

function montarBoasVindas({ nomeResponsavel, nomeNegocio, diasDeTeste, trialAte }) {
  const primeiro = String(nomeResponsavel || '').trim().split(/\s+/)[0];
  return {
    assunto: `Bem-vindo ao Sellergy Cloud${primeiro ? `, ${primeiro}` : ''}`,
    selo: 'Conta criada',
    titulo: `${primeiro ? `${primeiro}, a` : 'A'} conta ${nomeNegocio ? `da ${nomeNegocio} ` : ''}está pronta`,
    paragrafos: [
      `Você tem ${diasDeTeste} dias com tudo liberado, sem cartão${trialAte ? `, até ${dataHora(trialAte).split(' às')[0]}` : ''}.`,
      'Para começar bem: cadastre seus produtos ou serviços, conecte o WhatsApp e faça a primeira venda ou o primeiro agendamento. Em poucos minutos o sistema já trabalha por você.',
      'Precisando de ajuda, a Central de Ajuda explica cada tela passo a passo.',
    ],
    botao: { texto: 'Entrar no Sellergy', link: `${baseUrlApp()}/login` },
    rodape: 'Você recebeu este e-mail porque criou uma conta no Sellergy Cloud com este endereço.',
  };
}

function montarComprovanteAssinatura({ nomeNegocio, plano, ciclo, formaPagamento, valor, vencimento, aceite, usuario, aguardandoPagamento = false }) {
  return {
    // Assinar nao e pagar: o e-mail so diz "ativa" depois do pagamento (esse
    // aviso sai em pagamentoFatura.js, "Pagamento confirmado").
    assunto: aguardandoPagamento ? `Recebemos sua assinatura do plano ${plano}` : `Plano ${plano} contratado`,
    selo: 'Contratação do plano',
    titulo: `Plano ${plano} escolhido${nomeNegocio ? ` para ${nomeNegocio}` : ''}`,
    destaque: valor > 0 ? brl(valor) : undefined,
    paragrafos: [
      ...(aguardandoPagamento
        ? [`A assinatura fica ativa assim que o primeiro pagamento for confirmado${vencimento ? `, que vence em ${dataHora(vencimento).split(' às')[0]}` : ''}. Até lá, sua conta continua funcionando normalmente.`]
        : []),
      'Este é o comprovante da contratação. Guarde este e-mail: ele também registra o seu aceite dos Termos de uso.',
    ],
    blocos: [
      {
        titulo: 'Plano',
        linhas: [
          ['Plano', plano],
          ['Cobrança', ciclo === 'ANUAL' ? 'Anual' : 'Mensal'],
          ['Forma de pagamento', NOME_FORMA[formaPagamento] || formaPagamento || 'A escolher'],
          ...(valor > 0 ? [['Valor da primeira cobrança', brl(valor)]] : []),
          ...(vencimento ? [['Vencimento', dataHora(vencimento).split(' às')[0]]] : []),
        ],
      },
      {
        titulo: 'Aceite dos Termos de uso',
        linhas: aceite ? [
          ['Aceito por', usuario?.nome || usuario?.email || 'Titular da conta'],
          ...(usuario?.email && usuario?.nome ? [['E-mail', usuario.email]] : []),
          ['Data e hora', dataHora(aceite.criadoEm)],
          ['Versão dos Termos', dataBr(aceite.versaoTermos)],
          ...(aceite.ip ? [['Endereço IP', aceite.ip]] : []),
          ['Termos de uso', `${baseUrlApp()}/termos`],
          ['Política de privacidade', `${baseUrlApp()}/privacidade`],
        ] : [],
      },
    ],
    botao: { texto: 'Ver meu plano', link: `${baseUrlApp()}/app/plano` },
    rodape: 'Você recebeu este e-mail porque contratou ou alterou um plano no Sellergy Cloud.',
  };
}

module.exports = { montarBoasVindas, montarComprovanteAssinatura };
