// Chave de repeticao (cabecalho Idempotency-Key): uma por TENTATIVA de criar
// algo que nao pode duplicar (cobranca, lancamento). Clique duplo, reenvio da
// rede ou nova tentativa depois de um timeout vao com a mesma chave e o
// servidor devolve o que ja foi criado. Troque a chave quando o usuario mudar
// os dados ou depois de dar certo.
export function novaChave() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  } catch { /* sem crypto */ }
  return `k${Date.now()}${Math.random().toString(36).slice(2, 12)}`;
}

/** Opcoes do axios com a chave no cabecalho. */
export function comChave(chave) {
  return chave ? { headers: { 'Idempotency-Key': chave } } : undefined;
}
