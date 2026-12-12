// =====================================================================
// PAGAR A FATURA DENTRO DO SELLERGY — Pix (QR Code e copia e cola) e
// boleto (linha digitavel e PDF) da cobranca que o Asaas gerou.
// =====================================================================
// O cartao continua na pagina do Asaas: o numero nunca passa por aqui.
// Tudo e lido da API do Asaas na hora; nada de codigo Pix guardado no banco.
// =====================================================================

const prisma = require('../prisma');
const asaas = require('./asaasPlataforma');
const { sincronizarCobranca, recalcularStatus, registrarPeriodoPago, atualizarPeriodoPagoAte } = require('./cobranca');
const { avisar } = require('./avisos');

class ErroPagamento extends Error {
  constructor(mensagem, status, codigo) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

/**
 * Espelha a cobranca do Asaas na fatura e, se ela acabou de ser paga,
 * reativa a conta e avisa o cliente. Usado pelo webhook e pela consulta da
 * tela de pagamento (quem chegar primeiro aplica; o outro nao repete).
 * @returns {Promise<Object>} a fatura, com `pagaAgora`
 */
async function aplicarCobranca(clienteId, pg) {
  const fatura = await sincronizarCobranca(clienteId, pg);
  // pagaAgora so e verdade pra quem virou a fatura pra PAGA (ver sincronizarCobranca).
  const pagaAgora = !fatura.ignorada && fatura.status === 'PAGA' && fatura.statusAnterior !== 'PAGA';
  const estornada = !fatura.ignorada && fatura.statusAnterior === 'PAGA' && fatura.status !== 'PAGA';
  let periodoPagoAte = null;
  if (pagaAgora) {
    await prisma.cliente.updateMany({ where: { id: clienteId, statusAssinatura: { in: ['TRIAL', 'AGUARDANDO_PAGAMENTO', 'CANCELADA'] } }, data: { statusAssinatura: 'ATIVA' } });
    periodoPagoAte = await registrarPeriodoPago(fatura.id);
  }
  if (estornada) await atualizarPeriodoPagoAte(clienteId);
  await recalcularStatus(clienteId);
  if (pagaAgora) await avisar(clienteId, { ...textoPagamentoConfirmado({ valor: pg.value, periodoPagoAte, reciboUrl: fatura.reciboUrl }), dados: { faturaId: fatura.id } });
  // Nota fiscal (se ligada no CRM). Falha nao segura o pagamento: a rotina repete.
  if (pagaAgora) await require('./notaFiscal').emitirNotaDaFatura(fatura.id).catch((e) => console.error('[assinatura/nota] pagamento', fatura.id, e?.message));
  if (estornada) {
    // So estorno de verdade derruba a nota: contestacao no cartao (chargeback)
    // ainda pode ser revertida, e nota cancelada nao volta.
    if (pg.status === 'REFUNDED') await require('./notaFiscal').cancelarNotaDaFatura(fatura.id).catch((e) => console.error('[assinatura/nota] estorno', fatura.id, e?.message));
    await avisar(clienteId, {
      titulo: 'Pagamento estornado',
      mensagem: `O pagamento de ${brl(fatura.valor)} da fatura de ${fatura.competencia} foi estornado. Confira a situação em Meu plano.`,
      dados: { faturaId: fatura.id },
    });
  }
  return { ...fatura, pagaAgora };
}

function brl(v) {
  return `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function dataBr(d) {
  return new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

/** Texto do aviso "Pagamento confirmado". PURA. */
function textoPagamentoConfirmado({ valor, periodoPagoAte = null, reciboUrl = null }) {
  const partes = [`Recebemos ${brl(valor)} da sua assinatura do Sellergy. Obrigado!`];
  if (periodoPagoAte) partes.push(`Seu plano está pago até ${dataBr(periodoPagoAte)}.`);
  if (reciboUrl) partes.push(`Recibo: ${reciboUrl}`);
  return {
    titulo: 'Pagamento confirmado',
    mensagem: partes.join('\n'),
    emailExtra: {
      destaque: brl(valor),
      paragrafos: ['Recebemos o pagamento da sua assinatura do Sellergy. Obrigado por continuar com a gente!'],
      blocos: [{ titulo: 'Resumo', linhas: [['Valor pago', brl(valor)], ...(periodoPagoAte ? [['Plano pago até', dataBr(periodoPagoAte)]] : [])] }],
      links: reciboUrl ? [{ texto: 'Ver recibo', link: reciboUrl }] : [],
    },
    whatsapp: `*Pagamento confirmado*\nRecebemos ${brl(valor)} da sua assinatura do Sellergy.${periodoPagoAte ? ` Plano pago até ${dataBr(periodoPagoAte)}.` : ''}`,
  };
}

/** Cartao recusado (webhook): a cobranca continua aberta; avisa com o caminho. */
async function avisarCartaoRecusado(clienteId, fatura) {
  const link = fatura?.linkPagamento ? `\nTente outro cartão ou pague por Pix ou boleto: ${fatura.linkPagamento}` : '\nTente outro cartão ou pague por Pix ou boleto em Meu plano.';
  await avisar(clienteId, {
    titulo: 'Cartão recusado',
    mensagem: `O pagamento de ${brl(fatura?.valor)} no cartão não foi aprovado. Nada foi cobrado.${link}`,
    emailExtra: {
      blocos: [{ linhas: [['Valor', brl(fatura?.valor)], ['Forma de pagamento', 'Cartão de crédito'], ['Situação', 'Não aprovado']] }],
      ...(fatura?.linkPagamento ? { botao: { texto: 'Tentar de novo', link: fatura.linkPagamento }, links: [] } : {}),
    },
    dados: fatura?.id ? { faturaId: fatura.id } : null,
  });
}

/**
 * Link do comprovante (recibo) de uma fatura paga. Vem do Asaas
 * (transactionReceiptUrl) e fica guardado na fatura depois da 1a consulta.
 */
async function reciboDaFatura(clienteId, faturaId) {
  const fatura = await faturaDoCliente(clienteId, faturaId);
  if (fatura.status !== 'PAGA') throw new ErroPagamento('O recibo sai depois que a fatura é paga.', 409, 'FATURA_NAO_PAGA');
  if (fatura.reciboUrl) return { url: fatura.reciboUrl };
  if (!fatura.cobrancaExternaId || require('./mercadoPagoPlanos').daFatura(fatura) || !asaas.ativo()) {
    throw new ErroPagamento('Esta fatura foi baixada manualmente e não tem recibo do sistema de pagamento.', 404, 'RECIBO_INDISPONIVEL');
  }
  const pg = await asaas.obterCobranca(fatura.cobrancaExternaId);
  if (!pg?.transactionReceiptUrl) throw new ErroPagamento('O recibo ainda não está disponível. Tente de novo em alguns minutos.', 404, 'RECIBO_INDISPONIVEL');
  await prisma.faturaAssinatura.update({ where: { id: fatura.id }, data: { reciboUrl: pg.transactionReceiptUrl } });
  return { url: pg.transactionReceiptUrl };
}

/** Formas que a cobranca aceita dentro do sistema. UNDEFINED = o cliente escolhe. */
function formasDaCobranca(billingType) {
  if (billingType === 'PIX') return ['PIX'];
  if (billingType === 'BOLETO') return ['BOLETO'];
  if (billingType === 'CREDIT_CARD') return ['CREDIT_CARD'];
  return ['PIX', 'BOLETO', 'CREDIT_CARD'];
}

/**
 * Monta o que a tela mostra. Nunca devolve dado que nao seja da cobranca.
 * @param {Object} fatura fatura local ja sincronizada
 * @param {Object} pg cobranca do Asaas
 * @param {{ pix?:Object|null, boleto?:Object|null, pixErro?:string|null, boletoErro?:string|null }} extra
 */
function montarPagamento(fatura, pg, { pix = null, boleto = null, pixErro = null, boletoErro = null } = {}) {
  const aberta = fatura.status === 'ABERTA' || fatura.status === 'VENCIDA';
  const formas = pg ? formasDaCobranca(pg.billingType) : [];
  return {
    faturaId: fatura.id,
    competencia: fatura.competencia,
    valor: fatura.valor,
    vencimento: fatura.vencimento,
    status: fatura.status,
    pagaEm: fatura.pagaEm || null,
    formas: aberta ? formas : [],
    // Pagina do Asaas: unico caminho do cartao.
    link: aberta ? (pg?.invoiceUrl || fatura.linkPagamento || null) : null,
    pix: aberta && pix?.payload
      ? { copiaECola: pix.payload, qrCode: pix.encodedImage ? `data:image/png;base64,${pix.encodedImage}` : null, expiraEm: pix.expirationDate || null }
      : null,
    pixErro: aberta && formas.includes('PIX') && !pix?.payload ? (pixErro || 'O Pix não está disponível para esta fatura.') : null,
    boleto: aberta && boleto?.identificationField
      ? { linhaDigitavel: boleto.identificationField, pdf: pg?.bankSlipUrl || null }
      : null,
    boletoErro: aberta && formas.includes('BOLETO') && !boleto?.identificationField ? (boletoErro || 'O boleto não está disponível para esta fatura.') : null,
  };
}

async function faturaDoCliente(clienteId, faturaId) {
  const fatura = await prisma.faturaAssinatura.findFirst({ where: { id: faturaId, clienteId } });
  if (!fatura) throw new ErroPagamento('Fatura não encontrada.', 404, 'FATURA_NAO_ENCONTRADA');
  return fatura;
}

/**
 * Dados pra pagar a fatura na tela. `so: 'status'` so confere se ja caiu
 * (usado enquanto a tela espera o Pix), sem pedir QR Code nem boleto de novo.
 */
async function dadosDePagamento(clienteId, faturaId, { so = null } = {}) {
  const local = await faturaDoCliente(clienteId, faturaId);
  // Planos por Pix do Mercado Pago (ligado no CRM, ou fatura que ja tem Pix de la).
  const mp = require('./mercadoPagoPlanos');
  if (mp.cuidaDa(local)) return mp.dadosDePagamento(local, { so, montar: montarPagamento });
  // Fatura do modo manual (sem cobranca no Asaas): so a situacao.
  if (!local.cobrancaExternaId || mp.daFatura(local) || !asaas.ativo()) return montarPagamento(local, null);

  const pg = await asaas.obterCobranca(local.cobrancaExternaId);
  const fatura = await aplicarCobranca(clienteId, pg);
  const aberta = fatura.status === 'ABERTA' || fatura.status === 'VENCIDA';
  if (so === 'status' || !aberta || fatura.ignorada) return montarPagamento(fatura, pg);

  const formas = formasDaCobranca(pg.billingType);
  const [pix, boleto] = await Promise.allSettled([
    formas.includes('PIX') ? asaas.pixDaCobranca(pg.id) : Promise.resolve(null),
    formas.includes('BOLETO') ? asaas.boletoDaCobranca(pg.id) : Promise.resolve(null),
  ]);
  if (pix.status === 'rejected') console.warn('[assinatura/pagamento] pix', pg.id, pix.reason?.status, pix.reason?.message);
  if (boleto.status === 'rejected') console.warn('[assinatura/pagamento] boleto', pg.id, boleto.reason?.status, boleto.reason?.message);
  return montarPagamento(fatura, pg, {
    pix: pix.status === 'fulfilled' ? pix.value : null,
    boleto: boleto.status === 'fulfilled' ? boleto.value : null,
    pixErro: pix.status === 'rejected' ? 'O Pix ainda não está disponível. Pague por boleto ou cartão.' : null,
    boletoErro: boleto.status === 'rejected' ? 'Não foi possível gerar o boleto agora. Tente de novo em instantes.' : null,
  });
}

module.exports = {
  aplicarCobranca, dadosDePagamento, montarPagamento, formasDaCobranca, textoPagamentoConfirmado, avisarCartaoRecusado, reciboDaFatura, ErroPagamento,
};
