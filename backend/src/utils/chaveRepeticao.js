// Chave de repeticao (Idempotency-Key): o navegador manda uma chave por
// TENTATIVA; clique duplo, reenvio automatico da rede ou nova tentativa depois
// de um timeout chegam com a mesma chave e recebem o que ja foi criado.
// Mesmo formato que o Financeiro ja usa nos lancamentos.

/** Le a chave do cabecalho Idempotency-Key (ou do corpo). Invalida = null. PURA. */
function lerChaveRepeticao(req) {
  const bruto = req?.get?.('Idempotency-Key') || req?.body?.chaveRepeticao;
  if (typeof bruto !== 'string') return null;
  const t = bruto.trim();
  return /^[A-Za-z0-9_-]{8,100}$/.test(t) ? t : null;
}

// Pedidos iguais que chegam ao mesmo tempo (dois cliques no mesmo botao)
// dividem a mesma execucao: o segundo espera o primeiro e recebe o mesmo
// resultado, em vez de rodar de novo. Um processo de backend so, entao
// memoria basta (mesma premissa da trava do cartao).
const emAndamento = new Map();

/**
 * Roda `fn` uma vez por `chave` enquanto estiver em andamento.
 * @template T
 * @param {string} chave
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
function umaPorVez(chave, fn) {
  const atual = emAndamento.get(chave);
  if (atual) return atual;
  const promessa = (async () => fn())().finally(() => { emAndamento.delete(chave); });
  emAndamento.set(chave, promessa);
  return promessa;
}

module.exports = { lerChaveRepeticao, umaPorVez };
