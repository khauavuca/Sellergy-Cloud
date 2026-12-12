// Forma de pagamento com um nome só. O cartão é gravado de dois jeitos no
// banco (CREDITO/DEBITO nas vendas, CARTAO_CREDITO/CARTAO_DEBITO nos
// lançamentos manuais e em registros antigos): sem juntar, a mesma forma
// aparecia em duas linhas, uma delas com o código cru ou como "não informada".
const APELIDOS = { CARTAO_CREDITO: 'CREDITO', CARTAO_DEBITO: 'DEBITO' };

export const ROTULO_METODO = {
  PIX: 'Pix',
  DINHEIRO: 'Dinheiro',
  DEBITO: 'Cartão de débito',
  CREDITO: 'Cartão de crédito',
  BOLETO: 'Boleto',
  TRANSFERENCIA: 'Transferência',
  LINK: 'Link de pagamento',
};

/** Chave única da forma de pagamento ('' quando não informada). */
export function metodoCanonico(metodo) {
  const m = String(metodo || '').trim().toUpperCase();
  return APELIDOS[m] || m;
}

/** Nome para a tela; `vazio` quando a forma não foi informada. */
export function rotuloMetodo(metodo, vazio = 'Não informada') {
  const m = metodoCanonico(metodo);
  return m ? ROTULO_METODO[m] || m : vazio;
}
