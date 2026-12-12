// Service de Pagamentos (PSP). Config do provedor por tenant + ciclo de vida
// da Cobranca. Espelha backend/src/routes/pagamentos.routes.js.

import api from './api';

export async function obterConfig() {
  const r = await api.get('/pagamentos/config');
  return r.data;
}

export async function salvarConfig({ provedor, ativo, chave, segredoWebhook, chavePublica }) {
  const r = await api.put('/pagamentos/config', { provedor, ativo, chave: chave || undefined, segredoWebhook: segredoWebhook || undefined, chavePublica: chavePublica || undefined });
  return r.data;
}

export async function listarCobrancas(status) {
  const r = await api.get('/pagamentos/cobrancas', { params: status ? { status } : {} });
  return r.data;
}

// `chave` = chave de repeticao da tentativa (utils/chaveRepeticao.js): repetir
// o envio com a mesma chave devolve a mesma cobranca.
export async function criarCobranca(dados, chave) {
  const r = await api.post('/pagamentos/cobrancas', dados, chave ? { headers: { 'Idempotency-Key': chave } } : undefined);
  return r.data;
}

export async function sincronizar(id) {
  const r = await api.post(`/pagamentos/cobrancas/${id}/sincronizar`);
  return r.data;
}

/** Números do topo somados no servidor sobre todas as cobranças. */
export async function resumoCobrancas() {
  const r = await api.get('/pagamentos/resumo');
  return r.data;
}

/** Dá para estornar agora? Devolve { pode, motivo, valor, metodo, emDobro }. */
export async function consultarEstorno(id) {
  const r = await api.get(`/pagamentos/cobrancas/${id}/estorno`);
  return r.data;
}

/** Devolve o dinheiro no provedor. Devolve { ok, valor, cobranca }. */
export async function estornar(id) {
  const r = await api.post(`/pagamentos/cobrancas/${id}/estornar`);
  return r.data;
}

export default { obterConfig, salvarConfig, listarCobrancas, criarCobranca, sincronizar, resumoCobrancas, consultarEstorno, estornar };
