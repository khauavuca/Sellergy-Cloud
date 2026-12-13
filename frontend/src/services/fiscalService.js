// Service do Fiscal. Config do emissor por tenant + emissao/consulta de
// DocumentoFiscal. Espelha backend/src/routes/fiscal.routes.js.

import api from './api';

export async function obterConfig() {
  const r = await api.get('/fiscal/config');
  return r.data;
}

export async function salvarConfig(dados) {
  const r = await api.put('/fiscal/config', dados);
  return r.data;
}

export async function listarDocumentos(status) {
  const r = await api.get('/fiscal/documentos', { params: status ? { status } : {} });
  return r.data;
}

export async function emitir(dados) {
  const r = await api.post('/fiscal/documentos', dados);
  return r.data;
}

export async function obterDocumento(id) {
  const r = await api.get(`/fiscal/documentos/${id}`);
  return r.data;
}

export async function sincronizar(id) {
  const r = await api.post(`/fiscal/documentos/${id}/sincronizar`);
  return r.data;
}

export async function cancelar(id, motivo, { confirmarForaDoPrazo = false } = {}) {
  const r = await api.post(`/fiscal/documentos/${id}/cancelar`, { motivo, confirmarForaDoPrazo });
  return r.data;
}

/** Este negócio pode usar o ambiente de teste (homologação)? Só a conta de testes. */
export async function homologacaoLiberada() {
  const r = await api.get('/fiscal/homologacao');
  return !!r.data?.liberada;
}

export default { obterConfig, salvarConfig, listarDocumentos, emitir, obterDocumento, sincronizar, cancelar, homologacaoLiberada };
