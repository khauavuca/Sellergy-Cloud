// Le um valor digitado em reais aceitando "1234", "1234,56", "1.234,56",
// "1,234.56" e "R$ 1.234,56". Devolve NaN quando nao da pra entender.
export function lerValor(texto) {
  if (typeof texto === 'number') return texto;
  let s = String(texto ?? '').replace(/[R$\s]/g, '').trim();
  if (!s) return NaN;
  const virgula = s.lastIndexOf(',');
  const ponto = s.lastIndexOf('.');
  if (virgula > -1 && ponto > -1) {
    // O ultimo separador e o decimal; o outro e de milhar.
    s = virgula > ponto ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (virgula > -1) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (ponto > -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    // "1.234" ou "1.234.567": ponto de milhar, nao decimal.
    s = s.replace(/\./g, '');
  }
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}
