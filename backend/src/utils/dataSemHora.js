// Datas que chegam SEM hora ("2026-12-15"): de formulario (devolucao do
// aluguel, emissao da nota de compra) ou de provedor (Asaas manda dueDate e
// paymentDate so com o dia). `new Date('2026-12-15')` vira meia-noite UTC, que
// no Brasil e 21h do dia 14: a tela mostrava o dia anterior, o pagamento caia
// no mes errado e a cobranca vencia um dia antes.
//
// O negocio opera no horario de Brasilia (UTC-3, sem horario de verao).

const FUSO = '-03:00';
const SO_DIA = /^\d{4}-\d{2}-\d{2}$/;

const soDia = (valor) => typeof valor === 'string' && SO_DIA.test(valor.trim());

/** Dia de hoje no Brasil, "AAAA-MM-DD". PURA (com `agora` injetavel). */
function hojeNoBrasil(agora = new Date()) {
  return new Date(new Date(agora).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Data de calendario (sem hora) vira meio-dia no Brasil: nunca muda de dia. PURA. */
function dataDeCalendario(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const d = soDia(valor) ? new Date(`${valor.trim()}T12:00:00${FUSO}`) : new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Vencimento sem hora vale ate o fim daquele dia no Brasil. PURA. */
function vencimentoDoProvedor(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const d = soDia(valor) ? new Date(`${valor.trim()}T23:59:59${FUSO}`) : new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Momento do pagamento. Provedor que manda so o dia: se o dia e hoje, o
 * pagamento acabou de acontecer (agora); se e outro dia, meio-dia daquele dia.
 * Nunca devolve um momento no futuro. PURA.
 */
function pagamentoDoProvedor(valor, agora = new Date()) {
  const ag = new Date(agora);
  if (valor === null || valor === undefined || valor === '') return ag;
  if (soDia(valor)) {
    if (valor.trim() === hojeNoBrasil(ag)) return ag;
    const d = new Date(`${valor.trim()}T12:00:00${FUSO}`);
    return d.getTime() > ag.getTime() ? ag : d;
  }
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? ag : d;
}

module.exports = { soDia, hojeNoBrasil, dataDeCalendario, vencimentoDoProvedor, pagamentoDoProvedor };
