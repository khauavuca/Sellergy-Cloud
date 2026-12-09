// Moldura das paginas publicas (loja e agenda): aplica tema, fonte e cantos,
// e mostra aviso, capa e apresentacao configurados em Configuracoes.
import { useEffect } from 'react';
import { MapPin, AtSign } from 'lucide-react';
import clsx from 'clsx';
import { temaPublico, ALTURA_CAPA, COR_AVISO } from './temaPublico';

export default function VisualPublico({ aparencia = {}, className, children }) {
  const t = temaPublico(aparencia);

  useEffect(() => {
    if (!t.fonteGoogle) return undefined;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${t.fonteGoogle}&display=swap`;
    document.head.appendChild(link);
    return () => link.remove();
  }, [t.fonteGoogle]);

  return (
    <div data-visual="" className={clsx(t.classe, 'min-h-screen bg-[var(--bg-app)] text-[var(--text-main)]', className)} style={t.estilo}>
      {t.raio && (
        <style>{`[data-visual] .rounded-2xl,[data-visual] .rounded-xl,[data-visual] .rounded-lg,[data-visual] .rounded-md{border-radius:${t.raio}}[data-visual] img.rounded-xl{border-radius:${t.raio === '4px' ? '4px' : '16px'}}`}</style>
      )}
      {aparencia.aviso && (
        <div role="note" className={clsx('px-4 py-2 text-center text-sm font-semibold', COR_AVISO[aparencia.corAviso] || COR_AVISO.destaque)}>
          {aparencia.aviso}
        </div>
      )}
      {aparencia.capa && (
        <div className={clsx('w-full overflow-hidden bg-[var(--bg-subtle)]', ALTURA_CAPA[aparencia.alturaCapa] || ALTURA_CAPA.media)}>
          <img src={aparencia.capa} alt="" className="w-full h-full object-cover" />
        </div>
      )}
      {children}
    </div>
  );
}

/** Apresentacao, endereco e Instagram, abaixo do cabecalho. */
export function Apresentacao({ aparencia = {} }) {
  if (!aparencia.apresentacao && !aparencia.endereco && !aparencia.instagram) return null;
  return (
    <div className="mt-4 space-y-2">
      {aparencia.apresentacao && <p className="text-sm text-[var(--text-secondary)] whitespace-pre-line">{aparencia.apresentacao}</p>}
      {(aparencia.endereco || aparencia.instagram) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--text-muted)]">
          {aparencia.endereco && <span className="inline-flex items-center gap-1"><MapPin size={14} />{aparencia.endereco}</span>}
          {aparencia.instagram && (
            <a href={`https://instagram.com/${aparencia.instagram}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 min-h-6 font-semibold text-[var(--primary)]">
              <AtSign size={14} />{aparencia.instagram}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
