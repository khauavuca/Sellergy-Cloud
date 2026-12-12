// Converte a aparencia salva (backend conta/aparencia.js) em variaveis CSS e
// classes pra loja e agenda publicas. Sem React aqui (fast refresh).

export const FONTES = {
  padrao: { rotulo: 'Padrão', familia: null, google: null },
  moderna: { rotulo: 'Moderna', familia: "'Montserrat', system-ui, sans-serif", google: 'Montserrat:wght@400;600;700' },
  arredondada: { rotulo: 'Arredondada', familia: "'Nunito', system-ui, sans-serif", google: 'Nunito:wght@400;600;700' },
  elegante: { rotulo: 'Elegante', familia: "'Playfair Display', Georgia, serif", google: 'Playfair+Display:wght@400;600;700' },
  classica: { rotulo: 'Clássica', familia: "'Lora', Georgia, serif", google: 'Lora:wght@400;600;700' },
  luxo: { rotulo: 'Luxo', familia: "'Cormorant Garamond', Georgia, serif", google: 'Cormorant+Garamond:wght@500;600;700' },
  manuscrita: { rotulo: 'Manuscrita', familia: "'Dancing Script', cursive", google: 'Dancing+Script:wght@500;700' },
};

import { useEffect } from 'react';

/** Carrega a fonte do Google uma vez (nome no formato da URL css2). */
export function useFonteGoogle(google) {
  useEffect(() => {
    if (!google) return undefined;
    const href = `https://fonts.googleapis.com/css2?family=${google}&display=swap`;
    if (document.querySelector(`link[href="${href}"]`)) return undefined;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
    return () => link.remove();
  }, [google]);
}

const RAIOS = { retos: '4px', suaves: null, redondos: '22px' };

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminancia(hex) {
  const [r, g, b] = rgb(hex).map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const misturar = (hex, outro, p) => {
  const a = rgb(hex); const b = rgb(outro);
  return `#${a.map((c, i) => Math.round(c + (b[i] - c) * p).toString(16).padStart(2, '0')).join('')}`;
};

/** Texto legivel sobre a cor (preto ou branco). */
export const textoSobre = (hex) => (luminancia(hex) > 0.45 ? '#0A0A0A' : '#FFFFFF');

/**
 * @returns {{ classe: string, estilo: Object, fonteGoogle: string|null, raio: string|null }}
 */
export function temaPublico(a = {}) {
  const escuro = a.tema === 'escuro';
  const estilo = {};
  if (a.corPrincipal) {
    estilo['--primary'] = a.corPrincipal;
    estilo['--primary-hover'] = misturar(a.corPrincipal, escuro ? '#ffffff' : '#000000', 0.12);
    estilo['--text-on-primary'] = textoSobre(a.corPrincipal);
  }
  if (a.corFundo) {
    estilo['--bg-app'] = a.corFundo;
    estilo['--bg-subtle'] = misturar(a.corFundo, escuro ? '#ffffff' : '#000000', 0.05);
    const fundoEscuro = luminancia(a.corFundo) < 0.2;
    estilo['--bg-card'] = fundoEscuro ? misturar(a.corFundo, '#ffffff', 0.07) : '#FFFFFF';
  }
  const fonte = FONTES[a.fonte] || FONTES.padrao;
  if (fonte.familia) estilo.fontFamily = fonte.familia;
  const raio = RAIOS[a.cantos] || null;
  return {
    classe: escuro ? 'dark' : '',
    estilo,
    fonteGoogle: fonte.google,
    raio,
  };
}

export const ALTURA_CAPA = { baixa: 'h-28 sm:h-36', media: 'h-40 sm:h-56', alta: 'h-56 sm:h-80' };
export const COR_AVISO = {
  destaque: 'bg-[var(--primary)] text-[var(--text-on-primary)]',
  alerta: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  neutro: 'bg-[var(--bg-subtle)] text-[var(--text-main)] border-b border-[var(--border-main)]',
};
