// Entrada do aluguel (pagamento parcial). Produto de aluguel (temDevolucao)
// pode ter `entradaPercentual`: na reserva a cliente paga so essa parte e o
// restante vira uma conta a receber (LancamentoFinanceiro PENDENTE ligado a
// venda), cobrada na retirada (loja online) ou na devolucao (balcao).
// Produto comum e frete sao sempre pagos inteiros.

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Percentual valido de entrada (1 a 99) ou null. PURA. */
function percentualEntrada(produto) {
  const pct = Number(produto?.entradaPercentual);
  if (!produto?.temDevolucao || !Number.isInteger(pct) || pct < 1 || pct > 99) return null;
  return pct;
}

/**
 * Divide o valor entre o que se paga agora e o que fica pra depois. PURA.
 * @param {Array<{subtotal:number, produto:Object}>} itens
 * @param {{ desconto?: number, frete?: number }} [extras] desconto sobre os produtos; frete pago inteiro agora
 * @returns {{ total:number, agora:number, restante:number, temEntrada:boolean }}
 */
function dividirEntrada(itens, { desconto = 0, frete = 0 } = {}) {
  const bruto = centavos(itens.reduce((t, i) => t + (Number(i.subtotal) || 0), 0));
  const agoraBruto = itens.reduce((t, i) => {
    const pct = percentualEntrada(i.produto);
    return t + (Number(i.subtotal) || 0) * (pct === null ? 1 : pct / 100);
  }, 0);
  const liquido = Math.max(0, centavos(bruto - (Number(desconto) || 0)));
  const fator = bruto > 0 ? liquido / bruto : 1;
  const total = centavos(liquido + (Number(frete) || 0));
  const agora = Math.min(total, centavos(agoraBruto * fator + (Number(frete) || 0)));
  const restante = centavos(total - agora);
  // Menos de R$ 1 pra depois nao vale uma conta a receber: paga tudo agora.
  if (restante < 1) return { total, agora: total, restante: 0, temEntrada: false };
  return { total, agora, restante, temEntrada: true };
}

module.exports = { percentualEntrada, dividirEntrada, centavos };
