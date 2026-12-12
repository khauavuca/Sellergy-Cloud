// Presente de campanha: le o codigo do link (?p=CODIGO) e confere no servidor.
import { useCallback, useEffect, useState } from 'react';
import api from '../../services/api';
import { cabecalhoCliente, useContaCliente } from '../../services/contaCliente';

function codigoDoLink() {
  try { return new URLSearchParams(window.location.search).get('p') || ''; } catch { return ''; }
}

/**
 * @param {string} base  ex.: `/publico/loja/${slug}` ou `/publico/agenda/${slug}`
 * @returns {{ presente: Object|null, aplicar: (codigo:string)=>Promise<void>, remover: ()=>void, carregando: boolean, erro: string|null }}
 */
export function usePresente(base) {
  const [presente, setPresente] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(null);

  const aplicar = useCallback(async (codigo) => {
    const c = String(codigo || '').trim().toUpperCase();
    if (!c) return;
    setCarregando(true);
    setErro(null);
    try {
      const r = await api.get(`${base}/presente/${encodeURIComponent(c)}`);
      if (r.data.valido) setPresente(r.data);
      else { setPresente(null); setErro(r.data.motivo || 'Esse código não vale.'); }
    } catch {
      setErro('Não deu pra conferir o código agora.');
    } finally {
      setCarregando(false);
    }
  }, [base]);

  useEffect(() => {
    const c = codigoDoLink();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca o presente do link uma vez
    if (c) aplicar(c);
  }, [aplicar]);

  // Sem o link: o cliente logado ve sozinho o presente que recebeu desta loja.
  const token = useContaCliente()?.token;
  useEffect(() => {
    if (!token || codigoDoLink()) return undefined;
    let vivo = true;
    api.get(`${base}/meus-presentes`, { headers: cabecalhoCliente() })
      .then((r) => { const p = r.data?.presentes?.[0]; if (vivo && p) setPresente((atual) => atual || p); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [token, base]);

  return { presente, aplicar, remover: () => { setPresente(null); setErro(null); }, carregando, erro };
}

/** Desconto em reais (igual ao servidor), pra mostrar no total. */
export function descontoDoPresente(presente, valor) {
  if (presente?.tipo !== 'DESCONTO' || !(valor > 0)) return 0;
  const d = presente.desconto;
  return Math.round(Math.min(valor, d.tipo === 'PERCENTUAL' ? valor * (d.valor / 100) : d.valor) * 100) / 100;
}
