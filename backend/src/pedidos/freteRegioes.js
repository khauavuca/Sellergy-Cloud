// ATENCAO: a tabela manual de valores por regiao saiu de uso (fora da cidade
// o envio e por transportadora, ver frete/). Daqui a loja usa so `ativo`,
// `cidade` e `uf`: a cidade onde vale a entrega propria (pedidos/frete.js).
// As linhas continuam aceitas pra nao quebrar o que ja esta gravado.
//
// Frete pra fora da cidade da loja (Correios/transportadora): uma linha pro
// resto do estado da loja e uma por regiao do pais, com valor, prazo e
// "entrega ou nao". Um estado pode ter valor proprio (ajuste). Tudo PURO.

const REGIOES = {
  SE: { nome: 'Sudeste', ufs: ['SP', 'RJ', 'MG', 'ES'] },
  S: { nome: 'Sul', ufs: ['PR', 'SC', 'RS'] },
  CO: { nome: 'Centro-Oeste', ufs: ['DF', 'GO', 'MT', 'MS'] },
  NE: { nome: 'Nordeste', ufs: ['BA', 'PE', 'CE', 'MA', 'PB', 'RN', 'AL', 'SE', 'PI'] },
  N: { nome: 'Norte', ufs: ['AM', 'PA', 'AC', 'RO', 'RR', 'AP', 'TO'] },
};
const LINHAS = ['ESTADO', 'SE', 'S', 'CO', 'NE', 'N'];
const UFS = Object.values(REGIOES).flatMap((r) => r.ufs);

// Ponto de partida editavel (pacote pequeno saindo do Sudeste). Nao e tabela
// dos Correios: o lojista confere antes de salvar.
const SUGESTAO = {
  ESTADO: { valor: 22, prazoDe: 2, prazoAte: 4 },
  SE: { valor: 28, prazoDe: 3, prazoAte: 6 },
  S: { valor: 32, prazoDe: 4, prazoAte: 7 },
  CO: { valor: 38, prazoDe: 5, prazoAte: 8 },
  NE: { valor: 45, prazoDe: 6, prazoAte: 10 },
  N: { valor: 55, prazoDe: 8, prazoAte: 14 },
};

const regiaoDaUf = (uf) => Object.keys(REGIOES).find((k) => REGIOES[k].ufs.includes(uf)) || null;

/** "sao paulo" == "São Paulo " */
function mesmoTexto(a, b) {
  const n = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return n(a) !== '' && n(a) === n(b);
}

const numero = (v) => {
  if (typeof v === 'number') return v;
  const t = String(v ?? '').trim();
  if (t === '') return NaN;
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
};

/** Uma linha { valor, prazoDe, prazoAte, ativo } ou { erro }. */
function normalizarLinha(l, rotulo) {
  if (!l || typeof l !== 'object') return { erro: `Confira a linha ${rotulo}.` };
  const ativo = l.ativo !== false;
  const valor = numero(l.valor);
  if (ativo && !(valor >= 0 && valor <= 100000)) return { erro: `Confira o valor de ${rotulo}.` };
  const de = l.prazoDe === '' || l.prazoDe == null ? null : Math.round(numero(l.prazoDe));
  const ate = l.prazoAte === '' || l.prazoAte == null ? de : Math.round(numero(l.prazoAte));
  if (de !== null && !(de >= 0 && de <= 90 && ate >= de && ate <= 90)) return { erro: `Confira o prazo de ${rotulo}.` };
  return { linha: { valor: ativo ? Math.round(valor * 100) / 100 : null, prazoDe: de, prazoAte: de === null ? null : ate, ativo } };
}

/**
 * Configuracao de "fora da cidade" valida, ou { erro }.
 * Entrada: { ativo, cidade, uf, linhas: { ESTADO|SE|S|CO|NE|N: linha }, estados: { UF: linha } }
 */
function normalizarRegioes(b) {
  if (b === null) return { regioes: null };
  if (!b || typeof b !== 'object') return { erro: 'Confira o frete pra fora da cidade.' };
  const ativo = b.ativo === true;
  const uf = String(b.uf || '').trim().toUpperCase();
  const cidade = String(b.cidade || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (ativo && (!UFS.includes(uf) || cidade.length < 2)) return { erro: 'Informe a cidade e o estado da loja.' };
  const linhas = {};
  for (const k of LINHAS) {
    const r = normalizarLinha(b.linhas?.[k] ?? { ativo: false }, k === 'ESTADO' ? 'resto do estado' : REGIOES[k].nome);
    if (r.erro) return r;
    linhas[k] = r.linha;
  }
  const estados = {};
  for (const [u, l] of Object.entries(b.estados || {})) {
    const U = String(u).toUpperCase();
    if (!UFS.includes(U)) return { erro: `Estado inválido: ${u}.` };
    const r = normalizarLinha(l, U);
    if (r.erro) return r;
    estados[U] = r.linha;
  }
  return { regioes: { ativo, cidade, uf: UFS.includes(uf) ? uf : '', linhas, estados } };
}

/** Linha que vale pra um estado de destino, com o rotulo pro cliente; null se nao configurada. */
function linhaParaUf(regioes, ufDestino) {
  const uf = String(ufDestino || '').toUpperCase();
  if (!regioes || !UFS.includes(uf)) return null;
  if (regioes.estados?.[uf]) return { ...regioes.estados[uf], zona: uf };
  if (uf === regioes.uf) return regioes.linhas?.ESTADO ? { ...regioes.linhas.ESTADO, zona: 'ESTADO' } : null;
  const reg = regiaoDaUf(uf);
  return regioes.linhas?.[reg] ? { ...regioes.linhas[reg], zona: reg } : null;
}

/** "3 a 6 dias úteis" | "5 dias úteis" | null */
function textoPrazo(de, ate) {
  if (de === null || de === undefined) return null;
  if (!ate || ate === de) return `${de} ${de === 1 ? 'dia útil' : 'dias úteis'}`;
  return `${de} a ${ate} dias úteis`;
}

module.exports = { REGIOES, LINHAS, UFS, SUGESTAO, regiaoDaUf, mesmoTexto, normalizarRegioes, linhaParaUf, textoPrazo };
