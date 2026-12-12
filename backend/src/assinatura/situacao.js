// =====================================================================
// SITUACAO DA ASSINATURA — regra pura (sem banco), testavel.
// =====================================================================
// Decide, a partir dos campos do Cliente, se a conta pode operar, se esta
// em modo somente leitura e qual plano vale agora.
//
// Ciclo:
//   TRIAL (14 dias, plano Profissional) --assina--> AGUARDANDO_PAGAMENTO
//   AGUARDANDO_PAGAMENTO --1o pagamento confirmado--> ATIVA
//   AGUARDANDO_PAGAMENTO --1a fatura vencida ha 3 dias--> SUSPENSA
//   TRIAL vencido sem assinar ----------> somente leitura (nao apaga nada)
//   ATIVA --fatura vence--> ATRASADA (avisa, continua operando)
//   ATRASADA --DIAS_ATE_SUSPENDER--> SUSPENSA (somente leitura)
//   qualquer --pagou--> ATIVA
//
// "Somente leitura" e o bloqueio suave: o cliente ainda entra, consulta e
// exporta tudo, mas nao cria/edita. Nunca apagamos dado por atraso.
// =====================================================================

const { PLANO_DO_TRIAL } = require('../planos/catalogo');

const DIA_MS = 24 * 60 * 60 * 1000;
const DIAS_ATE_SUSPENDER = 10;
// Primeira cobranca nunca paga: so a folga do boleto (ate 3 dias uteis pra
// compensar). Nao ganha os 10 dias da renovacao, porque nunca pagou.
const DIAS_TOLERANCIA_PRIMEIRA = 3;
const ORDEM_PLANOS = ['BASIC', 'PRO', 'PREMIUM'];

/** O maior dos dois planos (pela ordem Basico < Profissional < Premium). */
function maiorPlano(a, b) {
  return ORDEM_PLANOS.indexOf(b) > ORDEM_PLANOS.indexOf(a) ? b : a;
}

/**
 * @param {{ plano?: string, statusAssinatura?: string, trialAte?: Date|string|null }} cliente
 * @param {Date} [agora]
 * @returns {{
 *   status: string, podeOperar: boolean, somenteLeitura: boolean,
 *   planoEfetivo: string, diasRestantesTrial: number|null,
 *   aviso: null|'TRIAL_ACABANDO'|'TRIAL_VENCIDO'|'AGUARDANDO_PAGAMENTO'|'PAGAMENTO_ATRASADO'|'CONTA_SUSPENSA'|'CONTA_CANCELADA'
 * }}
 */
function situacaoAssinatura(cliente, agora = new Date()) {
  const status = cliente?.statusAssinatura || 'ATIVA';
  const planoContratado = cliente?.plano || 'BASIC';
  const base = {
    status,
    podeOperar: true,
    somenteLeitura: false,
    planoEfetivo: planoContratado,
    diasRestantesTrial: null,
    aviso: null,
  };

  if (status === 'TRIAL') {
    const fim = cliente?.trialAte ? new Date(cliente.trialAte) : null;
    const restanteMs = fim ? fim.getTime() - agora.getTime() : -1;
    if (restanteMs <= 0) {
      return { ...base, podeOperar: false, somenteLeitura: true, diasRestantesTrial: 0, aviso: 'TRIAL_VENCIDO' };
    }
    const dias = Math.ceil(restanteMs / DIA_MS);
    return {
      ...base,
      planoEfetivo: PLANO_DO_TRIAL,
      diasRestantesTrial: dias,
      aviso: dias <= 3 ? 'TRIAL_ACABANDO' : null,
    };
  }

  if (status === 'AGUARDANDO_PAGAMENTO') {
    // Contratou e ainda nao pagou: opera normalmente (o aviso de teste some).
    // Enquanto sobram dias do teste, vale o maior entre o plano do teste e o
    // escolhido: escolher um plano menor nao tira nada antes da 1a cobranca.
    const testeVale = cliente?.trialAte && new Date(cliente.trialAte) > agora;
    return { ...base, planoEfetivo: testeVale ? maiorPlano(planoContratado, PLANO_DO_TRIAL) : planoContratado, aviso: 'AGUARDANDO_PAGAMENTO' };
  }
  if (status === 'ATRASADA') return { ...base, aviso: 'PAGAMENTO_ATRASADO' };
  if (status === 'SUSPENSA') return { ...base, podeOperar: false, somenteLeitura: true, aviso: 'CONTA_SUSPENSA' };
  if (status === 'CANCELADA') return { ...base, podeOperar: false, somenteLeitura: true, aviso: 'CONTA_CANCELADA' };
  return base;
}

/**
 * Proximo status a partir das faturas (usado pelo cron de assinaturas).
 * AGUARDANDO_PAGAMENTO nunca vira ATIVA por aqui: so o pagamento confirmado
 * (cobranca.marcarFaturaPaga / pagamentoFatura.aplicarCobranca) faz isso.
 * @param {{ statusAtual: string, faturaVencidaMaisAntiga?: Date|null, agora?: Date }} p
 */
function proximoStatusPorFaturas({ statusAtual, faturaVencidaMaisAntiga = null, agora = new Date() }) {
  if (statusAtual === 'TRIAL' || statusAtual === 'CANCELADA') return statusAtual;
  const diasAtraso = faturaVencidaMaisAntiga
    ? Math.floor((agora.getTime() - new Date(faturaVencidaMaisAntiga).getTime()) / DIA_MS)
    : null;
  if (statusAtual === 'AGUARDANDO_PAGAMENTO') {
    return diasAtraso !== null && diasAtraso >= DIAS_TOLERANCIA_PRIMEIRA ? 'SUSPENSA' : statusAtual;
  }
  if (diasAtraso === null) return 'ATIVA';
  if (diasAtraso >= DIAS_ATE_SUSPENDER) return 'SUSPENSA';
  return 'ATRASADA';
}

module.exports = { situacaoAssinatura, proximoStatusPorFaturas, maiorPlano, DIAS_ATE_SUSPENDER, DIAS_TOLERANCIA_PRIMEIRA, DIA_MS };
