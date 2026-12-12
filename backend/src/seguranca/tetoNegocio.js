// =====================================================================
// Teto por NEGOCIO de acoes publicas que disparam WhatsApp
// =====================================================================
// Pedir codigo de acesso e entrar na fila de encaixe sao rotas sem login que
// fazem o numero do lojista mandar mensagem (ou guardam um telefone pra
// mandar depois). O limite por IP nao protege o lojista de um ataque
// espalhado: aqui o teto e por negocio, por hora. Fica na memoria do
// processo da API (um processo so); reiniciar zera, o que e aceitavel.
// =====================================================================

const JANELA_MS = 60 * 60 * 1000;
const usos = new Map(); // chave -> [instantes]

/**
 * Registra um uso e diz se cabe no teto. `false` = estourou (nao registra).
 * @param {string} acao   ex.: 'codigo', 'fila'
 * @param {string} clienteId
 * @param {number} max    usos por hora
 */
function cabeNoTeto(acao, clienteId, max, agora = Date.now()) {
  if (!clienteId) return false;
  const chave = `${acao}:${clienteId}`;
  const recentes = (usos.get(chave) || []).filter((t) => agora - t < JANELA_MS);
  if (recentes.length >= max) {
    usos.set(chave, recentes);
    return false;
  }
  recentes.push(agora);
  usos.set(chave, recentes);
  // Limpeza barata: de vez em quando tira as chaves vencidas.
  if (usos.size > 5000) {
    for (const [k, v] of usos) if (!v.some((t) => agora - t < JANELA_MS)) usos.delete(k);
  }
  return true;
}

function limpar() {
  usos.clear();
}

const TETO_CODIGOS_HORA = Number(process.env.TETO_CODIGOS_POR_NEGOCIO_HORA || 120);
const TETO_FILA_SEM_CONTA_HORA = Number(process.env.TETO_FILA_SEM_CONTA_POR_NEGOCIO_HORA || 15);

module.exports = { cabeNoTeto, limpar, TETO_CODIGOS_HORA, TETO_FILA_SEM_CONTA_HORA };
