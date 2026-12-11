// Sessao do cliente final (conta Sellergy) no site publico: token no
// localStorage, mandado como "Authorization: Cliente <token>". Separado do
// login do painel (que e por cookie).
import { useSyncExternalStore } from 'react';
import api from './api';

const CHAVE = 'sellergy:cliente';
const ouvintes = new Set();

function ler() {
  try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch { return null; }
}

let atual = ler();

function avisar() { ouvintes.forEach((f) => f()); }

export function salvarSessao(token, conta) {
  atual = { token, conta };
  try { localStorage.setItem(CHAVE, JSON.stringify(atual)); } catch { /* sem storage: vale so nesta aba */ }
  avisar();
}

export function atualizarConta(conta) {
  if (!atual) return;
  salvarSessao(atual.token, conta);
}

export function sair() {
  atual = null;
  try { localStorage.removeItem(CHAVE); } catch { /* ok */ }
  avisar();
}

/** Cabecalho pra mandar nas chamadas que precisam da conta. */
export function cabecalhoCliente() {
  return atual?.token ? { Authorization: `Cliente ${atual.token}` } : {};
}

/** { token, conta } ou null — re-renderiza quando entra/sai. */
export function useContaCliente() {
  return useSyncExternalStore(
    (f) => { ouvintes.add(f); return () => ouvintes.delete(f); },
    () => atual,
    () => null,
  );
}

export const contaApi = {
  pedirCodigo: (telefone, slug) => api.post('/publico/conta/codigo', { telefone, slug }),
  entrar: (telefone, codigo, slug) => api.post('/publico/conta/entrar', { telefone, codigo, slug }),
  situacao: (telefone) => api.post('/publico/conta/situacao', { telefone }),
  login: (telefone, senha, slug) => api.post('/publico/conta/login', { telefone, senha, slug }),
  cadastrar: (dados) => api.post('/publico/conta/cadastrar', dados),
  salvarEnderecos: (enderecos) => api.put('/publico/conta/enderecos', { enderecos }, { headers: cabecalhoCliente() }),
  renovar: (slug) => api.post('/publico/conta/renovar', { slug }, { headers: cabecalhoCliente() }),
  eu: () => api.get('/publico/conta/eu', { headers: cabecalhoCliente() }),
  salvar: (dados, token) => api.put('/publico/conta/eu', dados, { headers: token ? { Authorization: `Cliente ${token}` } : cabecalhoCliente() }),
  resumo: () => api.get('/publico/conta/resumo', { headers: cabecalhoCliente() }),
  cancelarPacote: (id) => api.post(`/publico/conta/pacotes/${id}/cancelar`, {}, { headers: cabecalhoCliente() }),
};
