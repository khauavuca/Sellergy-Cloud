// Frete por distancia da loja online: faixas "ate X km = R$ Y". A distancia e
// de carro (OSRM); se a rota falhar, linha reta x 1,3. Endereco -> coordenada
// pelo OpenStreetMap (Nominatim), com o CEP (BrasilAPI) de reserva.
const { fetchComRetentativa } = require('../utils/httpSeguro');
const { mesmoTexto, linhaParaUf } = require('./freteRegioes');

const AGENTE = 'SellergyCloud/1.0 (frete da loja online)';
const MAX_FAIXAS = 10;

/** Faixas validas, em ordem: [{ ateKm, valor }]. Devolve { faixas } ou { erro }. PURA. */
function normalizarFaixas(lista) {
  if (!Array.isArray(lista) || !lista.length) return { erro: 'Cadastre pelo menos uma faixa de distância.' };
  if (lista.length > MAX_FAIXAS) return { erro: `No máximo ${MAX_FAIXAS} faixas.` };
  const faixas = [];
  for (const f of lista) {
    const km = Number(String(f?.ateKm ?? '').replace(',', '.'));
    const valor = Number(String(f?.valor ?? '').replace(',', '.'));
    if (!(km > 0 && km <= 500)) return { erro: 'A distância de cada faixa vai de 0,1 a 500 km.' };
    if (!(valor >= 0 && valor <= 100000)) return { erro: 'Confira o valor de cada faixa.' };
    faixas.push({ ateKm: Math.round(km * 10) / 10, valor: Math.round(valor * 100) / 100 });
  }
  faixas.sort((a, b) => a.ateKm - b.ateKm);
  if (new Set(faixas.map((f) => f.ateKm)).size !== faixas.length) return { erro: 'Duas faixas com a mesma distância.' };
  return { faixas };
}

/** Valor da faixa que cobre a distancia, ou null (fora da area). PURA. */
function valorPorFaixa(km, faixas) {
  const f = (faixas || []).find((x) => km <= x.ateKm);
  return f ? f.valor : null;
}

function haversineKm(a, b) {
  const R = 6371;
  const rad = (g) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function buscarJson(url) {
  const r = await fetchComRetentativa(url, { method: 'GET', headers: { 'User-Agent': AGENTE, Accept: 'application/json' } }, { timeoutMs: 7000, tentativas: 2 });
  return r.ok ? r.json() : null;
}

/**
 * Endereco -> { lat, lon }. Tenta rua+numero+cidade; depois so o CEP.
 * @param {{cep?:string, rua?:string, numero?:string|null, bairro?:string, cidade?:string, uf?:string}} e
 */
async function geocodificar(e) {
  const cep = String(e?.cep || '').replace(/\D/g, '');
  const q = new URLSearchParams({ format: 'json', limit: '1', countrycodes: 'br' });
  if (e?.rua && e?.cidade) {
    q.set('street', `${e.numero ? `${e.numero} ` : ''}${e.rua}`);
    q.set('city', e.cidade);
    if (e.uf) q.set('state', e.uf);
    if (cep.length === 8) q.set('postalcode', `${cep.slice(0, 5)}-${cep.slice(5)}`);
    const r = await buscarJson(`https://nominatim.openstreetmap.org/search?${q}`).catch(() => null);
    if (Array.isArray(r) && r[0]) return { lat: Number(r[0].lat), lon: Number(r[0].lon) };
    // Sem o numero/CEP as vezes acha so a rua.
    q.delete('postalcode');
    q.set('street', e.rua);
    const r2 = await buscarJson(`https://nominatim.openstreetmap.org/search?${q}`).catch(() => null);
    if (Array.isArray(r2) && r2[0]) return { lat: Number(r2[0].lat), lon: Number(r2[0].lon) };
  }
  if (cep.length === 8) {
    const b = await buscarJson(`https://brasilapi.com.br/api/cep/v2/${cep}`).catch(() => null);
    const c = b?.location?.coordinates;
    if (c?.latitude && c?.longitude) return { lat: Number(c.latitude), lon: Number(c.longitude) };
  }
  return null;
}

/** Km de carro entre dois pontos (OSRM); reserva: linha reta x 1,3. */
async function distanciaKm(a, b) {
  const url = `https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false`;
  const r = await buscarJson(url).catch(() => null);
  const metros = r?.routes?.[0]?.distance;
  if (Number.isFinite(metros)) return Math.round((metros / 1000) * 10) / 10;
  return Math.round(haversineKm(a, b) * 1.3 * 10) / 10;
}

/**
 * Cota o frete pra um endereco. config = ConfiguracaoCatalogo.
 * @returns {Promise<{ km:number, valor:number } | { erro:string, codigo:string }>}
 */
async function cotarFrete(config, endereco) {
  const origem = config?.origemEntrega;
  const faixas = config?.freteFaixas;
  if (!origem?.lat || !Array.isArray(faixas) || !faixas.length) {
    return { erro: 'A loja ainda não configurou o frete por distância.', codigo: 'FRETE_SEM_CONFIG' };
  }
  const destino = await geocodificar(endereco);
  if (!destino) return { erro: 'Não encontramos esse endereço no mapa. Confira o CEP, a rua e a cidade.', codigo: 'ENDERECO_NAO_LOCALIZADO' };
  const km = await distanciaKm(origem, destino);
  const valor = valorPorFaixa(km, faixas);
  if (valor === null) {
    const limite = faixas[faixas.length - 1].ateKm;
    return { erro: `Esse endereço fica a ${String(km).replace('.', ',')} km. A loja entrega até ${String(limite).replace('.', ',')} km.`, codigo: 'FORA_DA_AREA', km };
  }
  return { km, valor };
}

/** A loja cota o frete pelo endereco do cliente (km ou regiao)? */
function cotaPeloEndereco(config) {
  return config?.freteModo === 'DISTANCIA' || config?.freteRegioes?.ativo === true;
}

/**
 * Frete da entrega pro endereco do cliente, numa conta so:
 * - na cidade da loja: valor fixo ou faixa de km (como antes);
 * - por distancia, quem cai numa faixa paga a faixa, mesmo em cidade vizinha;
 * - fora disso, com "fora da cidade" ligado: a linha do estado/regiao.
 * @returns {Promise<{ valor:number, km:number|null, zona:string, prazoDe?:number|null, prazoAte?:number|null } | { erro:string, codigo:string }>}
 */
async function cotarEntrega(config, endereco) {
  const reg = config?.freteRegioes?.ativo ? config.freteRegioes : null;
  const naCidade = !reg || (mesmoTexto(endereco?.cidade, reg.cidade) && String(endereco?.uf || '').toUpperCase() === reg.uf);
  if (config?.freteModo === 'DISTANCIA') {
    const c = await cotarFrete(config, endereco);
    if (!c.erro) return { ...c, zona: 'CIDADE' };
    if (!reg || naCidade || c.codigo === 'FRETE_SEM_CONFIG') return c;
  } else if (naCidade) {
    return { valor: Number(config?.freteEntrega) || 0, km: null, zona: 'CIDADE' };
  }
  const linha = linhaParaUf(reg, endereco?.uf);
  if (!linha || !linha.ativo) {
    const uf = String(endereco?.uf || '').toUpperCase();
    return { erro: uf ? `A loja ainda não entrega em ${uf}.` : 'Informe o estado do endereço.', codigo: 'FORA_DA_AREA' };
  }
  return { valor: linha.valor, km: null, zona: linha.zona, prazoDe: linha.prazoDe, prazoAte: linha.prazoAte };
}

module.exports = { normalizarFaixas, valorPorFaixa, haversineKm, geocodificar, distanciaKm, cotarFrete, cotarEntrega, cotaPeloEndereco };
