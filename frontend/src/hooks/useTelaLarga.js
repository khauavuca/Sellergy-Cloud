import { useEffect, useState } from 'react';

// A coluna lateral das telas só fica ao lado do conteúdo a partir de 1280px.
// Abaixo disso ela desce para o fim da página: o detalhe abre em gaveta/modal
// por cima da tela, sem obrigar a rolar até ele.
const CONSULTA = '(min-width: 1280px)';

export function useTelaLarga() {
  const [larga, setLarga] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(CONSULTA).matches : true));
  useEffect(() => {
    const mq = window.matchMedia(CONSULTA);
    const aoMudar = () => setLarga(mq.matches);
    mq.addEventListener('change', aoMudar);
    return () => mq.removeEventListener('change', aoMudar);
  }, []);
  return larga;
}
