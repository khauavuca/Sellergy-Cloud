// Codigo IBGE do municipio a partir de cidade + UF (a nota fiscal exige o
// codigo, o cliente so sabe o nome). Lista oficial do IBGE por UF, guardada em
// memoria por 24 h. Sem rede: devolve { indisponivel: true } e quem chama
// segue sem o codigo (o emissor ainda pode devolver o codigo no cadastro).
// API: https://servicodados.ibge.gov.br/api/docs/localidades

const { fetchComRetentativa } = require('./httpSeguro');

const CACHE_MS = 24 * 60 * 60 * 1000;
const cache = new Map(); // UF -> { em, lista: [{ codigo, nome, chave }] }

/** "São João d'Aliança" -> "sao joao d alianca" (sem acento, caixa, pontuacao). */
function chaveCidade(nome) {
  return String(nome || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

async function municipiosDaUf(uf, { fetchFn = fetchComRetentativa } = {}) {
  const sigla = String(uf || '').toUpperCase();
  const guardado = cache.get(sigla);
  if (guardado && Date.now() - guardado.em < CACHE_MS) return guardado.lista;
  const resp = await fetchFn(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${encodeURIComponent(sigla)}/municipios`, {
    method: 'GET', headers: { accept: 'application/json' },
  }, { timeoutMs: 8000, tentativas: 2 });
  if (!resp.ok) throw new Error(`IBGE ${resp.status}`);
  const json = await resp.json();
  const lista = (Array.isArray(json) ? json : []).map((m) => ({ codigo: String(m.id), nome: m.nome, chave: chaveCidade(m.nome) }));
  if (!lista.length) throw new Error('IBGE sem municipios');
  cache.set(sigla, { em: Date.now(), lista });
  return lista;
}

/**
 * @returns {Promise<{ codigo: string, nome: string } | { naoEncontrado: true } | { indisponivel: true }>}
 */
async function codigoMunicipio(cidade, uf, opcoes) {
  let lista;
  try {
    lista = await municipiosDaUf(uf, opcoes);
  } catch {
    return { indisponivel: true };
  }
  const chave = chaveCidade(cidade);
  const achou = lista.find((m) => m.chave === chave);
  return achou ? { codigo: achou.codigo, nome: achou.nome } : { naoEncontrado: true };
}

module.exports = { codigoMunicipio, chaveCidade, _cache: cache };
