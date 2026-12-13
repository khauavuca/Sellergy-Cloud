// Moldura das paginas publicas (loja e agenda): aplica tema, fonte e cantos,
// e mostra aviso, banner e apresentacao configurados em Configuracoes.
import { useEffect, useRef } from 'react';
import { MapPin } from 'lucide-react';
import clsx from 'clsx';
import { temaPublico, ALTURA_CAPA, COR_AVISO, useFonteGoogle } from './temaPublico';

export default function VisualPublico({ aparencia = {}, className, children, previa = false }) {
  const t = temaPublico(aparencia);

  useFonteGoogle(t.fonteGoogle);

  // Altura do aviso em --altura-aviso: o cabecalho fixo da vitrine gruda logo abaixo dele.
  const raizRef = useRef(null);
  const avisoRef = useRef(null);
  useEffect(() => {
    const raiz = raizRef.current;
    const aviso = avisoRef.current;
    if (!raiz) return undefined;
    if (!aviso) { raiz.style.removeProperty('--altura-aviso'); return undefined; }
    const medir = () => raiz.style.setProperty('--altura-aviso', `${aviso.offsetHeight}px`);
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(aviso);
    return () => obs.disconnect();
  }, [aparencia.aviso]);

  return (
    <div data-visual="" ref={raizRef} // Coluna de altura minima da tela: o rodape (mt-auto) fica no fim mesmo com pouco produto.
      className={clsx(t.classe, 'min-h-screen flex flex-col [&>*]:w-full bg-[var(--bg-app)] text-[var(--text-main)]', className)} style={t.estilo}>
      {t.raio && (
        <style>{`[data-visual] .rounded-2xl,[data-visual] .rounded-xl,[data-visual] .rounded-lg,[data-visual] .rounded-md{border-radius:${t.raio}}[data-visual] img.rounded-xl{border-radius:${t.raio === '4px' ? '4px' : '16px'}}`}</style>
      )}
      {/* Aviso fixo no topo durante o scroll; o fundo da pagina por baixo evita transparencia nas cores com opacidade. */}
      {aparencia.aviso && (
        <div ref={avisoRef} className={clsx(previa ? 'relative' : 'sticky top-0 z-40', 'bg-[var(--bg-app)]')}>
          <div role="note" className={clsx('px-4 py-2 text-center text-sm font-semibold', COR_AVISO[aparencia.corAviso] || COR_AVISO.destaque)}>
            {aparencia.aviso}
          </div>
        </div>
      )}
      {/* Banner da unidade: faixa larga no topo (a capa de abertura e outra, em tela cheia). */}
      {aparencia.banner && (
        <div className={clsx('w-full overflow-hidden bg-[var(--bg-subtle)]', ALTURA_CAPA[aparencia.alturaCapa] || ALTURA_CAPA.media)}>
          <img src={aparencia.banner} alt="" className="w-full h-full object-cover" />
        </div>
      )}
      {children}
    </div>
  );
}

/** Logo do Instagram (contorno), no tamanho do texto. */
export function IconeInstagram({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.4" cy="6.6" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Link pro perfil: mostra o nome escolhido (ou o @), abre o Instagram. */
export function LinkInstagram({ aparencia = {}, className }) {
  if (!aparencia.instagram) return null;
  return (
    <a href={`https://instagram.com/${aparencia.instagram}`} target="_blank" rel="noopener noreferrer" className={clsx('inline-flex items-center gap-1.5 min-h-6 font-semibold text-[var(--primary)] hover:underline', className)}>
      <IconeInstagram size={15} />{aparencia.instagramNome || `@${aparencia.instagram}`}
    </a>
  );
}

/** Apresentacao, endereco e Instagram, abaixo do cabecalho (semContato: so o texto). */
export function Apresentacao({ aparencia = {}, semContato = false }) {
  if (semContato) aparencia = { ...aparencia, endereco: '', instagram: '' };
  if (!aparencia.apresentacao && !aparencia.endereco && !aparencia.instagram) return null;
  return (
    <div className="mt-4 space-y-2">
      {aparencia.apresentacao && <p className="text-sm text-[var(--text-secondary)] whitespace-pre-line">{aparencia.apresentacao}</p>}
      {(aparencia.endereco || aparencia.instagram) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--text-muted)]">
          {aparencia.endereco && <span className="inline-flex items-center gap-1"><MapPin size={14} />{aparencia.endereco}</span>}
          <LinkInstagram aparencia={aparencia} />
        </div>
      )}
    </div>
  );
}

/** Rodape da loja: como recebe, endereco e Instagram, no fim da pagina. */
export function RodapeLoja({ aparencia = {}, textoEntrega, folgaBarra = false }) {
  if (!textoEntrega && !aparencia.endereco && !aparencia.instagram) return null;
  return (
    <div className="mt-auto pt-10">
    <footer className={clsx('max-w-3xl mx-auto px-4 pt-5 border-t', folgaBarra ? 'pb-24' : 'pb-5', ' border-[var(--border-main)] space-y-2 text-sm text-[var(--text-muted)]')}>
      {textoEntrega && <p className="first-letter:uppercase">{textoEntrega}</p>}
      {(aparencia.endereco || aparencia.instagram) && (
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {aparencia.endereco && <span className="inline-flex items-center gap-1.5"><MapPin size={15} />{aparencia.endereco}</span>}
          <LinkInstagram aparencia={aparencia} />
        </div>
      )}
    </footer>
    </div>
  );
}
