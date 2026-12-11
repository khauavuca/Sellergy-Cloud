// =====================================================================
// PAGAR A FATURA DENTRO DO SELLERGY — Pix (QR Code e copia e cola) e
// boleto (linha digitavel e PDF) da cobranca que o Asaas gerou.
// =====================================================================
// O cartao continua na pagina do Asaas: o numero nunca passa por aqui.
// Tudo e lido da API do Asaas na hora; nada de codigo Pix guardado no banco.
// =====================================================================

const prisma = require('../prisma');
const asaas = require('./asaasPlataforma');
const { sincronizarCobranca, recalcularStatus } = require('./cobranca');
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
  const pagaAgora = !fatura.ignorada && fatura.status === 'PAGA' && fatura.statusAnterior !== 'PAGA';
  if (pagaAgora) {
    await prisma.cliente.updateMany({ where: { id: clienteId, statusAssinatura: { in: ['TRIAL', 'AGUARDANDO_PAGAMENTO', 'CANCELADA'] } }, data: { statusAssinatura: 'ATIVA' } });
  }
  await recalcularStatus(clienteId);
  if (pagaAgora) {
    await avisar(clienteId, {
      titulo: 'Pagamento confirmado',
      mensagem: `Recebemos R$ ${Number(pg.value).toFixed(2).replace('.', ',')} da sua mensalidade do Sellergy. Obrigado!`,
      dados: { faturaId: fatura.id },
    });
  }
  return { ...fatura, pagaAgora };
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
  // Fatura do modo manual (sem cobranca no Asaas): so a situacao.
  if (!local.cobrancaExternaId || !asaas.ativo()) return montarPagamento(local, null);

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

module.exports = { aplicarCobranca, dadosDePagamento, montarPagamento, formasDaCobranca, ErroPagamento };
