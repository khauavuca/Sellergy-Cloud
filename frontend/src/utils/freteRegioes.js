// Regioes do frete "fora da cidade". Mesma divisao do servidor
// (backend/src/pedidos/freteRegioes.js).
export const REGIOES = {
  SE: { nome: 'Sudeste', ufs: ['SP', 'RJ', 'MG', 'ES'] },
  S: { nome: 'Sul', ufs: ['PR', 'SC', 'RS'] },
  CO: { nome: 'Centro-Oeste', ufs: ['DF', 'GO', 'MT', 'MS'] },
  NE: { nome: 'Nordeste', ufs: ['BA', 'PE', 'CE', 'MA', 'PB', 'RN', 'AL', 'SE', 'PI'] },
  N: { nome: 'Norte', ufs: ['AM', 'PA', 'AC', 'RO', 'RR', 'AP', 'TO'] },
};
export const LINHAS = ['ESTADO', 'SE', 'S', 'CO', 'NE', 'N'];
export const UFS = Object.values(REGIOES).flatMap((r) => r.ufs).sort();

// Ponto de partida editavel; nao e tabela dos Correios.
export const SUGESTAO = {
  ESTADO: { valor: 22, prazoDe: 2, prazoAte: 4 },
  SE: { valor: 28, prazoDe: 3, prazoAte: 6 },
  S: { valor: 32, prazoDe: 4, prazoAte: 7 },
  CO: { valor: 38, prazoDe: 5, prazoAte: 8 },
  NE: { valor: 45, prazoDe: 6, prazoAte: 10 },
  N: { valor: 55, prazoDe: 8, prazoAte: 14 },
};

/** "3 a 6 dias úteis" | "5 dias úteis" | null */
export function textoPrazo(de, ate) {
  if (de === null || de === undefined) return null;
  if (!ate || ate === de) return `${de} ${de === 1 ? 'dia útil' : 'dias úteis'}`;
  return `${de} a ${ate} dias úteis`;
}
